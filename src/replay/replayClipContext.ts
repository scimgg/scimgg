import type { ReplayDisplayFrame } from '../core/ReplayRecorder';
import { ReplaySafetyError } from '../core/replaySafety';
import type { ReplayEffectContextFrame } from '../render/core/replayEffectContext';
import { describeYamaPrimaries } from '../render/scene/yamaReplayIndex';
import type { StoredReplayEffectContextFrame as ContextFrame } from './format/effectContextFormat';
import { MAX_REPLAY_FRAMES } from './format/limits';

const EFFECT_EVENTS = new Set([
  'attack_started',
  'spell_targeted',
  'spell_self_cast',
  'player_graphic_applied',
  'npc_graphic_applied',
  'item_consumed',
  'hit_applied',
  'xp_drop',
  // Not an effect, but a clip has to carry the chat that came before its start.
  'game_message',
  'intro_started',
  'intro_completed',
  'encounter_visual',
  'voidflare_exploded',
  'voidflare_destroyed',
  'actor_despawned',
  'actor_presentations_removed',
  // The shapes `decodeLegacyReplayFrames` converts, kept so clipping frames not yet loaded carries them.
  'inferno_visual',
  'colosseum_visual',
  'inferno_clear_minions',
]);

/**
 * The opening context of a clip starting at `beforeFrame` (`ReplayFrame.effectContext`): every
 * earlier frame's effect-relevant state and events, after any context those frames carry
 * themselves. Metadata-resolved lifetimes cannot be safely truncated by a fixed tick lookback.
 */
export function createReplayEffectContext(
  frames: readonly ReplayDisplayFrame[],
  beforeFrame: number,
): readonly ReplayEffectContextFrame[] {
  const result: ContextFrame[] = [...((frames[0]?.effectContext ?? []) as readonly ContextFrame[])];
  const last = result.at(-1);
  let previousKey = last ? stationaryStateKey(last.state) : undefined;
  for (let index = 0; index < beforeFrame; index++) {
    const frame = frames[index];
    const state = frame.state;
    const context: ContextFrame = {
      throughTick: state.currentTick,
      state: {
        currentTick: state.currentTick,
        playerPosition: state.playerPosition,
        playerPreviousPosition: state.playerPreviousPosition,
        playerMovementPath: state.playerMovementPath,
        primaryNpcPosition: state.primaryNpcPosition,
        primaryNpcSize: state.primaryNpcSize,
        playerEquipment: { weapon: state.playerEquipment.weapon, shield: state.playerEquipment.shield },
        npcs: state.npcs.map((npc) => ({
          id: npc.id,
          npcTypeId: npc.npcTypeId,
          archetypeId: npc.archetypeId,
          role: npc.role,
          alive: npc.alive,
          position: npc.position,
          previousPosition: npc.previousPosition,
          // The renderer walks a multi-step move along its path; a projectile homing on the NPC must too.
          ...(npc.movementPath === undefined ? {} : { movementPath: npc.movementPath }),
          ...(npc.crawlMovement === undefined ? {} : { crawlMovement: npc.crawlMovement }),
          facingAngle: npc.facingAngle,
          lockedFacing: npc.lockedFacing,
          actionFacing: npc.actionFacing,
          combatTargetId: npc.combatTargetId,
          size: npc.size,
          hp: npc.hp,
          maxHp: npc.maxHp,
          spawnTick: npc.spawnTick,
          despawnTick: npc.despawnTick,
          outline: npc.outline,
        })),
      },
      events: frame.events.filter((event) => EFFECT_EVENTS.has(event.type)),
      npcPrimaries: describeYamaPrimaries(state),
    };
    const key = stationaryStateKey(context.state);
    const previous = result.at(-1);
    if (
      previous &&
      key !== undefined &&
      key === previousKey &&
      context.events.length === 0 &&
      context.npcPrimaries.length === 0 &&
      (state.currentTick === previous.throughTick || state.currentTick === previous.throughTick + 1)
    ) {
      result[result.length - 1] = { ...previous, throughTick: state.currentTick };
    } else {
      result.push(context);
      if (result.length > MAX_REPLAY_FRAMES)
        throw new ReplaySafetyError('validation-work-limit', { actual: result.length, limit: MAX_REPLAY_FRAMES });
    }
    previousKey = key;
  }
  // The indexes read no NPC field a stored context leaves out (`ReplayEffectContextNpc`).
  return result as unknown as readonly ReplayEffectContextFrame[];
}

function stationaryStateKey(state: ContextFrame['state']): string | undefined {
  const stationary =
    state.playerMovementPath.length === 0 &&
    state.playerPosition[0] === state.playerPreviousPosition[0] &&
    state.playerPosition[1] === state.playerPreviousPosition[1] &&
    state.npcs.every(
      (npc) =>
        npc.position[0] === npc.previousPosition[0] &&
        npc.position[1] === npc.previousPosition[1] &&
        (npc.crawlMovement === undefined || state.currentTick >= npc.crawlMovement.startTick + 2),
    );
  return stationary ? JSON.stringify({ ...state, currentTick: 0 }) : undefined;
}
