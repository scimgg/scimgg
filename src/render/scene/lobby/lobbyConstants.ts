import { LOBBY_CENTER, LOBBY_STATUE_SIZE, type LobbyStageStation } from '../../../encounters/lobby/metadata';
import type { Mesh3DCommand } from '../../core/commands';

export interface EmbeddedMeshCommand extends Mesh3DCommand {
  positions: Float32Array;
  normals: Float32Array;
  uvs?: Float32Array;
  perVertexHslColors: Float32Array;
  perVertexAlphas?: Float32Array;
  indices?: Uint16Array | Uint32Array;
  animated?: boolean;
}

export interface LobbyRenderContext {
  baseZ: number;
}

export const LOBBY_MAP_X = 25;
export const LOBBY_MAP_Y = 73;
export const LOBBY_LEVEL = 0;
export const YAMA_LOBBY_ACTOR_ID = 'lobby-npc-1';
export const LOBBY_DISPLAY_SIZE = LOBBY_STATUE_SIZE;

/**
 * What `scene-effects.vert.glsl` and `scene.frag.glsl` do with a mesh, as `u_animParams.x`. The shaders repeat
 * these numbers; the other three parameters mean something different to each effect.
 */
export const LOBBY_EFFECT = {
  /** Slowly turning, twinkling stars. */
  stars: 7,
  shootingStars: 8,
  dust: 12,
  /** Ruins rolling about their own axes. */
  ruins: 14,
  statue: 15,
  /** A figure mirrored in the glass. */
  reflection: 16,
  starBelt: 17,
  /** The causeway's nearest piers mirrored in the glass. */
  pierReflections: 19,
  /** The soft shadow under a statue. */
  contact: 20,
} as const;

export const IDENTITY_MATRIX = new Float32Array([1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1]);
export const ARENA_CENTER_X = LOBBY_CENTER.x;
export const ARENA_CENTER_Y = LOBBY_CENTER.y;

// Incoming skylight. The statue shader uses its reverse, toward the sky.
const LIGHT_DIR_X = -0.09;
const LIGHT_DIR_Y = 0.55;
const LIGHT_DIR_Z = -0.83;

/** The center of a statue's footprint. */
export function lobbyStationCenter({ position }: Pick<LobbyStageStation, 'position'>): { x: number; y: number } {
  return { x: position[0] + LOBBY_DISPLAY_SIZE / 2, y: position[1] + LOBBY_DISPLAY_SIZE / 2 };
}

export function faceLuminanceShift(nx: number, ny: number, nz: number): number {
  const dot = nx * LIGHT_DIR_X + ny * LIGHT_DIR_Y + nz * LIGHT_DIR_Z;
  return Math.round(-dot * 7);
}

export function hash(x: number, y: number): number {
  let h = Math.imul(x ^ 0x5bd1e995, 0x5bd1e995);
  h ^= Math.imul(y ^ 0x5bd1e995, 0x5bd1e995);
  h ^= h >>> 13;
  h = Math.imul(h, 0x5bd1e995);
  return h >>> 0;
}
