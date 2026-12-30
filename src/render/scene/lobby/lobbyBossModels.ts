import { baseEncounterKind } from '../../../encounters/catalog';
import { LOBBY_BOSS_NPCS, LOBBY_NPC_ENCOUNTERS, type LobbyBossNpcDefinition } from '../../../encounters/lobby/metadata';
import { packHsl } from '../../../rs/util/ColorUtil';
import type { Mesh3DCommand, NpcMesh3DCommand, RenderCommand } from '../../core/commands';
import { PRIMARY_NPC_ACTOR_ID } from '../../npc/NpcInstanceManager';
import { getLocCenterHeight, getTerrainHeightInterpolated } from '../../shared/renderUtils';
import type { NpcHitTestData } from '../types';
import { lobbyNpcRenderId } from './lobbyAnimations';
import type { LobbyExploreView } from './lobbyExploreCamera';
import { LOBBY_DISPLAY_SIZE, LOBBY_EFFECT, unpackHsl, YAMA_LOBBY_ACTOR_ID } from './lobbyShared';

type LobbyMeshCommand = Mesh3DCommand & {
  /** Model-space vertex positions of the geometry being drawn, as `[x, y, z, ...]`. */
  positions?: Float32Array;
  perVertexHslColors?: Float32Array;
  perVertexAlphas?: Float32Array;
};

export interface LobbyNpcInstanceManagerLike {
  getNpcTypeSize(npcTypeId: number): number | null | undefined;
  getTerrainHeights(): Int32Array[] | null;
  setInstanceModelMatrix(actorId: string, modelMatrix: Float32Array): void;
  getInstanceMeshCommands(actorId: string): LobbyMeshCommand[] | null | undefined;
}

export type LobbyCelShadedCache = Map<string, { colors: Float32Array; alphas: Float32Array }>;

/** Ground contact is measured once per scene; remeasuring idle animation frames makes the statue slide. */
export type LobbyFootprintCache = Map<string, PosedFootprint>;

/** The meshes of the player's own body: its opaque and translucent parts (`SceneCompositor.buildPlayerMesh3D`). */
const PLAYER_MESH_PREFIX = 'player-model-';

export function forceTransparentPlayerMeshToOpaque(command: Mesh3DCommand): Mesh3DCommand {
  if (!command.meshId.startsWith(PLAYER_MESH_PREFIX) || !command.meshId.endsWith('-transparent')) {
    return command;
  }

  const { blend: _blend, ...rest } = command;
  return {
    ...rest,
    depth: 'readwrite',
  };
}

/**
 * Share of the silhouette's height, measured up from its lowest point, treated as the
 * model's ground-contact base.
 */
const FOOTPRINT_SLAB_FRACTION = 0.15;

/** Where an instance's drawn geometry meets the floor, in OSRS model units. */
interface PosedFootprint {
  /** Center of the base geometry (`x` = east/west, `z` = north/south). */
  centerX: number;
  centerZ: number;
  /** Lowest point. OSRS model space is `-Y = up`, so positive means below the origin plane. */
  bottomY: number;
}

/**
 * Measure one posed frame because rest-pose bounds omit animation and NpcType resize.
 * Use a thin ground-slab mean instead of the full silhouette so limbs do not shift the base.
 * Geometry deeper than `hiddenBelowY` (see `LobbyBossNpcDefinition`) is left out of both.
 */
function measurePosedFootprint(
  commands: LobbyMeshCommand[] | null | undefined,
  hiddenBelowY = Infinity,
  centerByBounds = false,
): PosedFootprint | null {
  if (!commands || commands.length === 0) return null;

  let topY = Infinity;
  let bottomY = -Infinity;
  for (const command of commands) {
    const positions = command.positions;
    if (!positions) continue;
    for (let i = 1; i < positions.length; i += 3) {
      const y = positions[i];
      if (y > hiddenBelowY) continue;
      if (y < topY) topY = y;
      if (y > bottomY) bottomY = y;
    }
  }
  if (bottomY === -Infinity) return null;

  const slabTop = bottomY - (bottomY - topY) * FOOTPRINT_SLAB_FRACTION;
  let sumX = 0;
  let sumZ = 0;
  let count = 0;
  let minX = Infinity;
  let maxX = -Infinity;
  let minZ = Infinity;
  let maxZ = -Infinity;
  for (const command of commands) {
    const positions = command.positions;
    if (!positions) continue;
    for (let i = 0; i < positions.length; i += 3) {
      if (positions[i + 1] < slabTop || positions[i + 1] > hiddenBelowY) continue;
      if (centerByBounds) {
        // The left claw has far more vertices than the right. The bounds keep the hands centered
        // on either side of the blocker instead of dragging the whole assembly toward one wrist.
        minX = Math.min(minX, positions[i]);
        maxX = Math.max(maxX, positions[i]);
        minZ = Math.min(minZ, positions[i + 2]);
        maxZ = Math.max(maxZ, positions[i + 2]);
      } else {
        sumX += positions[i];
        sumZ += positions[i + 2];
      }
      count++;
    }
  }
  if (count === 0) return { centerX: 0, centerZ: 0, bottomY };
  if (centerByBounds) return { centerX: (minX + maxX) / 2, centerZ: (minZ + maxZ) / 2, bottomY };
  return { centerX: sumX / count, centerZ: sumZ / count, bottomY };
}

/** The render instance that draws `boss`. */
function statueRenderId({ actorId, npcTypeId }: Pick<LobbyBossNpcDefinition, 'actorId' | 'npcTypeId'>): string {
  return lobbyNpcRenderId({ id: actorId, npcTypeId });
}

/** The render ids of the statues cut off at their support plane. */
const TRIMMED_STATUES: ReadonlySet<string> = new Set(
  LOBBY_BOSS_NPCS.filter((boss) => boss.trimToSupport).map(statueRenderId),
);

/**
 * Raises whatever hangs below a statue's support plane up to it (`-Y` is up): the one rule for what a trimmed
 * statue draws and what picks it. Heights sit every `stride` values from `first`.
 */
function trimToSupport(heights: Float32Array | Int32Array, supportY: number, first = 0, stride = 1): void {
  for (let i = first; i < heights.length; i += stride) {
    if (heights[i] > supportY) heights[i] = supportY;
  }
}

export function applyLobbyBossTransforms(
  npcInstanceManager: LobbyNpcInstanceManagerLike,
  celShadedCache: LobbyCelShadedCache,
  footprintCache: LobbyFootprintCache,
): void {
  for (const boss of LOBBY_BOSS_NPCS) {
    const actorId = statueRenderId(boss);
    const naturalSize = npcInstanceManager.getNpcTypeSize(boss.npcTypeId) || 1;
    const scaleFactor = (boss.displaySize ?? LOBBY_DISPLAY_SIZE) / naturalSize;
    const scale = (1 / 128) * scaleFactor;
    const theta = (boss.facingAngle / 2048) * 2 * Math.PI;
    const cos = Math.cos(theta);
    const sin = Math.sin(theta);
    const meshCommands = npcInstanceManager.getInstanceMeshCommands(actorId);
    let footprint = footprintCache.get(actorId);
    if (!footprint) {
      footprint = measurePosedFootprint(meshCommands, boss.hiddenBelowModelY, !!boss.locFigure) ?? undefined;
      if (footprint) footprintCache.set(actorId, footprint);
    }

    // Trim only the lobby instance's posed draw buffers, shared by the two draws. The
    // source model and the vertices the animation system poses from stay untouched.
    if (boss.trimToSupport && footprint && meshCommands) {
      for (const { positions } of meshCommands) {
        if (positions) trimToSupport(positions, footprint.bottomY, 1, 3);
      }
    }

    // The renderer pins authored pivots at tile centers; lobby statues center the rotated ground-contact base instead.
    const modelLift = (footprint?.bottomY ?? 0) * scale;
    const centerOffsetX = scale * (cos * (footprint?.centerX ?? 0) + sin * (footprint?.centerZ ?? 0));
    const centerOffsetY = scale * (-sin * (footprint?.centerX ?? 0) + cos * (footprint?.centerZ ?? 0));

    const tx = boss.position[0] + LOBBY_DISPLAY_SIZE / 2 - centerOffsetX;
    const ty = boss.position[1] + LOBBY_DISPLAY_SIZE / 2 - centerOffsetY;
    const tz =
      getLocCenterHeight(
        npcInstanceManager.getTerrainHeights(),
        boss.position[0],
        boss.position[1],
        LOBBY_DISPLAY_SIZE,
        LOBBY_DISPLAY_SIZE,
      ) + modelLift;

    npcInstanceManager.setInstanceModelMatrix(
      actorId,
      new Float32Array([
        scale * cos,
        -scale * sin,
        0,
        0,
        0,
        0,
        -scale,
        0,
        scale * sin,
        scale * cos,
        0,
        0,
        tx,
        ty,
        tz,
        1,
      ]),
    );

    if ((boss as { available?: boolean }).available === true) {
      continue;
    }

    if (!meshCommands) {
      continue;
    }

    for (const command of meshCommands) {
      if (command.perVertexHslColors) {
        let cached = celShadedCache.get(command.meshId);
        if (!cached || cached.colors.length !== command.perVertexHslColors.length) {
          const colors = new Float32Array(command.perVertexHslColors);
          const sourceAlphas = command.perVertexAlphas;
          const alphas = sourceAlphas ? new Float32Array(sourceAlphas) : new Float32Array(colors.length);
          if (!sourceAlphas) {
            alphas.fill(1.0);
          }

          for (let i = 0; i < colors.length; i++) {
            const { l } = unpackHsl(colors[i]);
            const luminance = l / 254;
            const band =
              luminance >= 0.82
                ? 5
                : luminance >= 0.65
                  ? 4
                  : luminance >= 0.47
                    ? 3
                    : luminance >= 0.3
                      ? 2
                      : luminance >= 0.14
                        ? 1
                        : 0;
            let finalS = 160;
            let finalL = 64;
            let alphaValue = 0.72;

            if (band === 0) {
              finalS = 0;
              finalL = 6;
              alphaValue = 0.28;
            } else if (band === 1) {
              finalS = 0;
              finalL = 14;
              alphaValue = 0.34;
            } else if (band === 2) {
              finalS = 32;
              finalL = 22;
              alphaValue = 0.42;
            } else if (band === 3) {
              finalL = 34;
              alphaValue = 0.52;
            } else if (band === 4) {
              finalL = 48;
              alphaValue = 0.62;
            }

            colors[i] = packHsl(0, finalS, finalL);
            const originalAlpha = sourceAlphas ? sourceAlphas[i] : 1.0;
            alphas[i] = originalAlpha < 0.01 ? 0 : Math.min(1.0, alphaValue * originalAlpha);
          }

          cached = { colors, alphas };
          celShadedCache.set(command.meshId, cached);
        }

        command.perVertexHslColors = cached.colors;
        command.perVertexAlphas = cached.alphas;
      } else if (command.perVertexAlphas) {
        let cached = celShadedCache.get(command.meshId);
        if (!cached || cached.alphas.length !== command.perVertexAlphas.length) {
          const alphas = new Float32Array(command.perVertexAlphas);
          for (let i = 0; i < alphas.length; i++) {
            alphas[i] *= 0.65;
          }
          cached = { colors: new Float32Array(0), alphas };
          celShadedCache.set(command.meshId, cached);
        }
        command.perVertexAlphas = cached.alphas;
      }
    }
  }
}

/** How far below the glass a reflection fades out, in tiles. */
const REFLECTION_REACH = 6.5;
/** How much of a figure the glass gives back at its feet. */
const REFLECTION_STRENGTH = 0.68;

/** What an emphasized figure's reflection gains in strength, and in reach, over one at rest. */
const REFLECTION_STRENGTH_GAIN = 0.32;
const REFLECTION_REACH_GAIN = 12;

/**
 * The draw enlarged by `growth` about the center of its base, so a figure and its reflection stay joined at the
 * glass. Only the draw: the instance's own matrix, which picking reads, keeps its size.
 */
function grownAtBase(command: NpcMesh3DCommand, foot: PosedFootprint | undefined, growth: number): NpcMesh3DCommand {
  if (!foot || growth === 0) return command;
  const m = command.modelMatrix.slice();
  for (let axis = 0; axis < 3; axis++) {
    m[12 + axis] -= growth * (m[axis] * foot.centerX + m[4 + axis] * foot.bottomY + m[8 + axis] * foot.centerZ);
  }
  for (let i = 0; i < 12; i++) m[i] *= 1 + growth;
  return { ...command, modelMatrix: m };
}

/**
 * One draw of a figure mirrored in the glass, fading with depth. It shares the draw's own
 * geometry and pose, so it moves with it.
 *
 * @param glassY The model height that stands on the glass, in OSRS units (`+Y` is down).
 * @param emphasis From a figure at rest (0) to the selected one (1).
 */
function reflectionOf(command: NpcMesh3DCommand, glassY: number, opacity = 1, emphasis = 0): NpcMesh3DCommand {
  const modelMatrix = command.modelMatrix.slice();
  // The model's height runs down the world's by `scale`; turn it over at the glass.
  const scale = -modelMatrix[6];
  modelMatrix[6] = scale;
  modelMatrix[14] -= 2 * glassY * scale;
  return {
    ...command,
    modelMatrix,
    // Mirrored, its faces wind the other way.
    cullFace: command.cullFace === 'none' ? 'none' : command.cullFace === 'front' ? 'back' : 'front',
    shaderId: 'scene-effects',
    // This effect reads none, and leaving them out saves uploading them with every pose.
    normals: undefined,
    uniforms: {
      u_animParams: [
        LOBBY_EFFECT.reflection,
        (REFLECTION_STRENGTH + REFLECTION_STRENGTH_GAIN * emphasis) * opacity,
        glassY,
        (REFLECTION_REACH + REFLECTION_REACH_GAIN * emphasis) / scale,
      ],
    },
    // One surface, without its far side showing through the near one.
    blend: 'normal',
    depth: 'readwrite',
    depthPrepass: true,
  };
}

/**
 * Each drawn statue mirrored in the glass it stands on. The reflections are neither picked nor walked round.
 *
 * @param models The statues' draws this frame; one left undrawn has no reflection.
 */
export function lobbyStatueReflections(
  models: readonly RenderCommand[],
  npcInstanceManager: Pick<LobbyNpcInstanceManagerLike, 'getInstanceMeshCommands'>,
  footprintCache: LobbyFootprintCache,
  lookAt: (actorId: string) => LobbyStatueLook,
): NpcMesh3DCommand[] {
  const drawn = new Set(models);
  const reflections: NpcMesh3DCommand[] = [];
  for (const boss of LOBBY_BOSS_NPCS) {
    const renderId = statueRenderId(boss);
    const footprint = footprintCache.get(renderId);
    const { opacity, emphasis, growth } = lookAt(boss.actorId);
    if (!footprint || opacity === 0) continue;
    for (const command of npcInstanceManager.getInstanceMeshCommands(renderId) ?? []) {
      if (drawn.has(command)) {
        const figure = grownAtBase(command as NpcMesh3DCommand, footprint, growth);
        reflections.push(reflectionOf(figure, footprint.bottomY, opacity, emphasis));
      }
    }
  }
  return reflections;
}

/**
 * The player's body, wherever `commands` draws it, mirrored in the glass as the statues are. A player hidden or
 * still loading has none.
 */
export function lobbyPlayerReflections(
  commands: readonly RenderCommand[],
  terrainHeights: Int32Array[] | null,
): NpcMesh3DCommand[] {
  return commands.flatMap((command) => {
    if (command.kind !== 'mesh3d' || !command.meshId.startsWith(PLAYER_MESH_PREFIX)) return [];
    const body = command as NpcMesh3DCommand;
    const { modelMatrix } = body;
    // Its matrix lifts the whole body by its rest pose and animation, so the glass is found from there: every part
    // turns over at the same height, not at its own lowest point.
    const floorZ = -getTerrainHeightInterpolated(terrainHeights, modelMatrix[12], modelMatrix[13]) / 128;
    return [reflectionOf(body, (modelMatrix[14] - floorZ) / -modelMatrix[6])];
  });
}

/** The statues among this frame's draws `models`, by actor id: none hidden or still loading. */
export function lobbyStatuesDrawn(
  models: readonly RenderCommand[],
  npcInstanceManager: Pick<LobbyNpcInstanceManagerLike, 'getInstanceMeshCommands'>,
): ReadonlySet<string> {
  const submitted = new Set(models);
  const drawn = new Set<string>();
  for (const boss of LOBBY_BOSS_NPCS) {
    const commands = npcInstanceManager.getInstanceMeshCommands(statueRenderId(boss));
    if (commands?.some((command) => submitted.has(command))) drawn.add(boss.actorId);
  }
  return drawn;
}

/** How a statue is drawn. */
export interface LobbyStatueLook {
  /** Its exposure: 1 at rest, more when pointed at or selected. */
  readonly light: number;
  /** How much of it shows, 0 to 1. */
  readonly opacity: number;
  /** How far its reflection is raised, from one at rest (0) to the selected statue's (1). */
  readonly emphasis: number;
  /** How much larger than its size it is drawn, as a fraction of it. */
  readonly growth: number;
}

type Response = Pick<LobbyStatueLook, 'light' | 'emphasis' | 'growth'>;

const AT_REST: Response = { light: 1, emphasis: 0, growth: 0 };
/** Pointed at from the player's own camera, where the figures are smaller than in Explore. */
const HOVERED: Response = { light: 1.16, emphasis: 0.86, growth: 0.046 };
/** Pointed at in Explore. */
const POINTED: Response = { light: 1.135, emphasis: 0.63, growth: 0.046 * 0.82 };
const SELECTED: Response = { light: 1.19, emphasis: 1, growth: 0.046 };

/** How long a level takes to rise and to fall. One with `overshoot` rises that share past its target, then settles. */
interface LevelTiming {
  readonly riseMs: number;
  readonly fallMs: number;
  /** Time to settle directly at a new target when a previous change is still in flight. */
  readonly interruptedMs?: number;
  readonly overshoot?: number;
}

/** How long a statue takes to come or go. */
const FADE_MS = 240;
// A turn back can reach the labels sooner. Finish an interrupted fade one 60 Hz frame early.
const FADE: LevelTiming = { riseMs: FADE_MS, fallMs: FADE_MS, interruptedMs: FADE_MS - 1000 / 60 };
const LIGHT: LevelTiming = { riseMs: 175, fallMs: 275 };
const GROWTH: LevelTiming = { riseMs: 260, fallMs: 260, overshoot: 0.07 };
/** The share of its rise an overshooting level spends reaching its peak. */
const PEAK_AT = 0.71;
/** The most a statue shows as the camera passes it by. */
const PASSING_OPACITY = 0.6;

const eased = (from: number, to: number, t: number) => from + (to - from) * t * t * (3 - 2 * t);

/** One level per statue, `rest` until set. Each change starts from the level as it is, so it never jumps. */
class EasedLevels {
  private readonly changes = new Map<
    string,
    { from: number; via?: number; to: number; start: number; duration: number }
  >();

  constructor(
    private readonly rest: number,
    private readonly timing: LevelTiming,
  ) {}

  set(actorId: string, to: number, now: number): void {
    const change = this.changes.get(actorId);
    if (to === (change?.to ?? this.rest) && change?.via === undefined) return;
    const from = this.at(actorId, now);
    const { riseMs, fallMs, interruptedMs } = this.timing;
    const normal = to > from ? riseMs : fallMs;
    const duration = change && from !== change.to ? (interruptedMs ?? normal) : normal;
    this.changes.set(actorId, { from, to, start: now, duration });
  }

  /**
   * Eases to `via`, then straight on to `to`. One still on its way to `via` keeps its time: quick turns back and
   * forth would otherwise hold it there.
   */
  setVia(actorId: string, via: number, to: number, now: number): void {
    const change = this.changes.get(actorId);
    if (change?.via === via && change.to === to && now - change.start < FADE_MS) return;
    this.changes.set(actorId, { from: this.at(actorId, now), via, to, start: now, duration: FADE_MS });
  }

  at(actorId: string, now: number): number {
    const change = this.changes.get(actorId);
    if (!change) return this.rest;
    const { from, via, to, duration } = change;
    const { overshoot } = this.timing;
    const t = Math.max(0, now - change.start) / duration;
    if (overshoot !== undefined && to > from && t < 1) {
      const peak = to + (to - from) * overshoot;
      return t < PEAK_AT ? eased(from, peak, t / PEAK_AT) : eased(peak, to, (t - PEAK_AT) / (1 - PEAK_AT));
    }
    if (via === undefined) return t >= 1 ? to : eased(from, to, t);
    return t >= 2 ? to : t >= 1 ? eased(via, to, t - 1) : eased(from, via, t);
  }

  clear(): void {
    this.changes.clear();
  }
}

/** Each statue's actor id, by the base kind of the encounter it opens. */
const STATUE_BY_KIND: ReadonlyMap<string, string> = new Map(
  Object.entries(LOBBY_NPC_ENCOUNTERS).map(([actorId, card]) => [baseEncounterKind(card.encounterKind), actorId]),
);

/** The statue that opens `kind`'s encounter, by actor id, or none: a kind without a statue is nobody's. */
function statueOfKind(kind: string | undefined): string | undefined {
  return kind === undefined ? undefined : STATUE_BY_KIND.get(baseEncounterKind(kind));
}

/** The statues that open an encounter, west to east: the way Explore's camera travels them. */
const GALLERY = [...STATUE_BY_KIND.values()];

/** The statues the camera passes from one group to another: those standing between the two, none for neighbors. */
function statuesBetween(from: readonly string[], to: readonly string[]): ReadonlySet<string> {
  const [a, b] = [from, to].map((kinds) =>
    kinds.map((kind) => GALLERY.indexOf(statueOfKind(kind) ?? '')).filter((place) => place >= 0),
  );
  if (a.length === 0 || b.length === 0) return new Set();
  // Groups that share statues, or one within the other, leave nothing between.
  const [after, before] = Math.max(...a) < Math.min(...b) ? [a, b] : [b, a];
  return new Set(GALLERY.slice(Math.max(...after) + 1, Math.min(...before)));
}

/**
 * Which statues show, and in what light. The lobby shows them all as they are. Explore leaves only the ones it
 * frames, so no other fills the view or passes for a choice, and lights the one pointed at. The rest fade where
 * they stand; closing Explore gives the whole lobby back at once, with the player's own camera.
 *
 * The statue pointed at, in the lobby or in Explore, and the selected one stand out by their light, a stronger
 * reflection and a slight growth, which reduced motion leaves out. A selection keeps the reflection to itself.
 *
 * On the way to a group further along, the statues between show faintly as the camera sweeps by, so it never
 * crosses an empty hall. They are gone again before it arrives, or just after when turned back and forth quickly.
 */
export class LobbyStatueLooks {
  private view: LobbyExploreView | undefined;
  /** The actor pointed at in the lobby itself. */
  private hovered: string | null | undefined;
  /** The kinds the camera last set off from, and when. */
  private from: readonly string[] = [];
  private leftAt = -Infinity;
  private readonly opacity = new EasedLevels(1, FADE);
  private readonly light = new EasedLevels(AT_REST.light, LIGHT);
  private readonly emphasis = new EasedLevels(AT_REST.emphasis, LIGHT);
  private readonly growth = new EasedLevels(AT_REST.growth, GROWTH);
  private readonly reducedMotion =
    typeof window === 'undefined' ? undefined : window.matchMedia?.('(prefers-reduced-motion: reduce)');

  /**
   * Turns to `view`, or to the lobby itself, from `now` (milliseconds) on.
   *
   * @param hoveredActorId The actor pointed at in the lobby. Explore goes by its view alone.
   */
  show(view: LobbyExploreView | undefined, now: number, hoveredActorId?: string | null): void {
    if (!view) {
      if (this.view) this.clear();
      if (hoveredActorId === this.hovered) return;
      this.hovered = hoveredActorId;
      for (const { actorId } of LOBBY_BOSS_NPCS) {
        this.respond(actorId, actorId === hoveredActorId ? HOVERED : AT_REST, now);
      }
      return;
    }
    if (view === this.view) return;
    const kinds = this.view?.kinds;
    this.view = view;
    if (kinds?.length !== view.kinds.length || view.kinds.some((kind, i) => kind !== kinds[i])) {
      // Turned again this soon, the camera is still nearer the group it left than the one it was heading for.
      if (now - this.leftAt >= FADE_MS / 2) {
        this.from = kinds ?? [];
        this.leftAt = now;
      }
      const framed = new Set(view.kinds.map(statueOfKind));
      const passed = statuesBetween(this.from, view.kinds);
      for (const { actorId } of LOBBY_BOSS_NPCS) {
        if (passed.has(actorId)) this.opacity.setVia(actorId, PASSING_OPACITY, 0, now);
        else this.opacity.set(actorId, framed.has(actorId) ? 1 : 0, now);
      }
    }
    const pointed = statueOfKind(view.hoveredKind);
    const selected = statueOfKind(view.selectedKind);
    for (const { actorId } of LOBBY_BOSS_NPCS) {
      const response = actorId === selected ? SELECTED : actorId === pointed ? POINTED : AT_REST;
      // Even a selection without a statue keeps the reflection from the one pointed at.
      const reflects = actorId === selected || view.selectedKind === undefined;
      this.respond(actorId, reflects ? response : { ...response, emphasis: AT_REST.emphasis }, now);
    }
  }

  private respond(actorId: string, { light, emphasis, growth }: Response, now: number): void {
    this.light.set(actorId, light, now);
    this.emphasis.set(actorId, emphasis, now);
    this.growth.set(actorId, growth, now);
  }

  at(actorId: string, now: number): LobbyStatueLook {
    return {
      light: this.light.at(actorId, now),
      opacity: this.opacity.at(actorId, now),
      emphasis: this.emphasis.at(actorId, now),
      growth: this.reducedMotion?.matches ? 0 : this.growth.at(actorId, now),
    };
  }

  clear(): void {
    this.view = undefined;
    this.hovered = undefined;
    this.leftAt = -Infinity;
    this.opacity.clear();
    this.light.clear();
    this.emphasis.clear();
    this.growth.clear();
  }
}

/**
 * The statues' draws `models` as they look: lit by the lobby's own light, and one wholly faded left out. Each is a
 * copy sharing its arrays, since the instances draw the originals again next frame. Any draw that is no statue's
 * stays the same command.
 *
 * @param lightStrength The lobby light's share, down to 0 for the figures' plain colors.
 */
export function drawLobbyStatues(
  models: readonly RenderCommand[],
  npcInstanceManager: Pick<LobbyNpcInstanceManagerLike, 'getInstanceMeshCommands'>,
  lookAt: (actorId: string) => LobbyStatueLook,
  footprintCache: LobbyFootprintCache,
  lightStrength = 1,
): RenderCommand[] {
  const looks = new Map<RenderCommand, LobbyStatueLook & { heading: number; foot?: PosedFootprint }>();
  for (const boss of LOBBY_BOSS_NPCS) {
    const renderId = statueRenderId(boss);
    const heading = (boss.facingAngle * Math.PI) / 1024;
    const look = { ...lookAt(boss.actorId), heading, foot: footprintCache.get(renderId) };
    for (const command of npcInstanceManager.getInstanceMeshCommands(renderId) ?? []) looks.set(command, look);
  }
  return models.flatMap((command) => {
    const look = looks.get(command);
    if (!look) return [command];
    if (look.opacity === 0) return [];
    const drawn: NpcMesh3DCommand = {
      ...grownAtBase(command as NpcMesh3DCommand, look.foot, look.growth),
      shaderId: 'scene-effects',
      // The light finds each posed face's own normal in the shader.
      normals: undefined,
      uniforms: { u_animParams: [LOBBY_EFFECT.statue, look.light * lightStrength, look.opacity, look.heading] },
      // Fades as one surface, without its far side showing through the near one.
      ...(look.opacity < 1 && { blend: 'normal', depth: 'readwrite', depthPrepass: true }),
    };
    return [drawn];
  });
}

/**
 * The statues' posed geometry cut off where their draws are, for picking and the clickbox overlay.
 *
 * @param entries By render id.
 * @param trimmedHeights A buffer for each trimmed statue, refilled by every call: the posed heights themselves
 * belong to the animation. Entries from an earlier call change with it.
 */
export function trimLobbyHitTestData(
  entries: Array<{ actorId: string; hitTestData: NpcHitTestData }>,
  footprintCache: LobbyFootprintCache,
  trimmedHeights: Map<string, Int32Array>,
): Array<{ actorId: string; hitTestData: NpcHitTestData }> {
  return entries.map((entry) => {
    const { actorId, hitTestData } = entry;
    const support = footprintCache.get(actorId);
    if (!support || !TRIMMED_STATUES.has(actorId)) return entry;
    const posed = hitTestData.verticesY;
    let heights = trimmedHeights.get(actorId);
    if (heights?.length !== posed.length) {
      heights = new Int32Array(posed.length);
      trimmedHeights.set(actorId, heights);
    }
    heights.set(posed);
    trimToSupport(heights, support.bottomY);
    return { actorId, hitTestData: { ...hitTestData, verticesY: heights } };
  });
}

/**
 * The statues' clickboxes under their own ids. Statues stand close together, and a click opens an encounter, so
 * the one drawn under the cursor goes before a nearer one whose clickbox merely reaches that far.
 */
export function remapLobbyHitTestData(
  entries: Array<{ actorId: string; hitTestData: NpcHitTestData }>,
): Array<{ actorId: string; hitTestData: NpcHitTestData }> {
  return entries.map(({ actorId, hitTestData }) => ({
    actorId: actorId === PRIMARY_NPC_ACTOR_ID ? YAMA_LOBBY_ACTOR_ID : actorId,
    hitTestData: { ...hitTestData, prefersDrawnFaces: true },
  }));
}
