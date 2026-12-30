import type { ActorId } from '../../core/actors/types';
import { getSpecialAttackDef } from '../../core/combat/player/specialAttacks/registry';
import {
  type AttackKind,
  type CoreGameEvent,
  type GameEvent,
  isCoreEvent,
  type WeaponMotion,
} from '../../core/events/types';
import { eventPlayerActorId, PLAYER_ACTOR_ID } from '../../core/players/playerIds';
import { getSpellVisuals } from '../../data/spellVisuals';
import {
  getPlayerBlockAnimations,
  getWeaponAnimationSetWithFallbacks,
  getWeaponStyleAttackAnimation,
  PLAYER_EAT_SEQ_ID,
} from '../../data/weaponAnimations';
import { getWeaponCombatVisuals } from '../../data/weaponCombatVisuals';
import type { PlayerEquipment } from '../../rs/model/PlayerModelLoader';
import type { AnimationSequence } from './animation';
import type { ReplayEffectSourceFrame } from './replayEffectContext';
import type { PrimarySpec } from './replayPrimaryIndex';

/** `graphic` is the sequence a player graphic plays with (`player_graphic_applied.sequenceId`). */
export type PlayerPrimaryKind = 'attack' | 'consume' | 'block' | 'intro' | 'forced_move' | 'stumble' | 'graphic';
/** `death` never competes for the slot: it is played outright (`partnerLife`), so no cue has it. */
export type PlayerPrimaryClip = { readonly sequence: AnimationSequence; readonly kind: PlayerPrimaryKind | 'death' };
export type PlayerPrimaryCue = {
  readonly tick: number;
  readonly kind: PlayerPrimaryKind;
  readonly sequenceIds: readonly number[];
};
export type PlayerAttackIntent =
  | { readonly kind: 'spell'; readonly castAnimationId: number; readonly fallbackAnimationId: number | undefined }
  | {
      readonly kind: 'weapon';
      readonly weaponId: number | undefined;
      readonly attackKind?: AttackKind;
      readonly weaponMotion?: WeaponMotion;
      readonly specAnimationId?: number;
    };

/** What an attack plays, live and in replay; `weaponId` is the weapon it was made with. */
export function playerAttackIntent(
  event: Extract<CoreGameEvent, { type: 'attack_started' }>,
  weaponId: number | undefined,
): PlayerAttackIntent {
  if (event.spellId !== undefined) {
    const spell = getSpellVisuals(event.spellId);
    return {
      kind: 'spell',
      castAnimationId: spell?.castAnimationId ?? 1162,
      fallbackAnimationId: spell?.fallbackAnimationId,
    };
  }
  // A special plays the weapon's own animation (e.g. dragon claws' Slice and Dice), not its swing.
  const specAnimationId =
    event.usingSpecialAttack && weaponId !== undefined ? getSpecialAttackDef(weaponId)?.animationId : undefined;
  return {
    kind: 'weapon',
    weaponId,
    attackKind: event.attackKind,
    ...(event.weaponMotion === undefined ? {} : { weaponMotion: event.weaponMotion }),
    ...(specAnimationId === undefined ? {} : { specAnimationId }),
  };
}

export function playerAttackSequenceIds(intent: PlayerAttackIntent): number[] {
  switch (intent.kind) {
    case 'spell':
      return [intent.castAnimationId, intent.fallbackAnimationId].filter((id) => id !== undefined);
    case 'weapon':
      return [
        intent.specAnimationId,
        getWeaponStyleAttackAnimation(intent.weaponId, intent.attackKind),
        getWeaponCombatVisuals(intent.weaponId, undefined, false, intent.weaponMotion)?.attackAnimation,
        ...getWeaponAnimationSetWithFallbacks(intent.weaponId).map((set) => set.attack),
      ].filter((id): id is number => id !== undefined && id >= 0);
    default: {
      const exhaustive: never = intent;
      throw exhaustive;
    }
  }
}

export function playerPrimarySpec(
  sequence: AnimationSequence,
  kind: PlayerPrimaryKind,
): PrimarySpec<PlayerPrimaryClip> {
  return {
    clip: { sequence, kind },
    priority: sequence.forcedPriority,
    duration: sequence.frameLengths.reduce((total, length) => total + length, 0),
    delay: 0,
    replaces: kind !== 'block' && kind !== 'stumble' && kind !== 'graphic',
  };
}

export function describePlayerPrimaries(frame: ReplayEffectSourceFrame): readonly PlayerPrimaryCue[] {
  return describePlayerPrimaryEvents(frame.events, frame.state.playerEquipment);
}

/**
 * `actorId`'s primary animation cues among one tick's `events`: the user's by default, or a simulated partner's.
 * `equipment` is what that player wears after the tick.
 */
export function describePlayerPrimaryEvents(
  events: readonly GameEvent[],
  equipment: PlayerEquipment,
  actorId: ActorId = PLAYER_ACTOR_ID,
): readonly PlayerPrimaryCue[] {
  const cues: PlayerPrimaryCue[] = [];
  let attack: PlayerPrimaryCue | undefined;
  let intro: PlayerPrimaryCue | undefined;
  let forcedMove: PlayerPrimaryCue | undefined;
  for (const event of events) {
    const own = eventPlayerActorId(event) === actorId;
    if (own && isCoreEvent(event, 'player_forced_move') && event.sequenceId !== undefined)
      forcedMove = {
        tick: event.tick,
        kind: event.stumble ? 'stumble' : 'forced_move',
        sequenceIds: [event.sequenceId],
      };
    if (own && event.type === 'item_consumed')
      cues.push({ tick: event.tick, kind: 'consume', sequenceIds: [PLAYER_EAT_SEQ_ID] });
    if (isCoreEvent(event, 'hit_applied') && event.targetId === actorId)
      cues.push({
        tick: event.tick,
        kind: 'block',
        sequenceIds: getPlayerBlockAnimations(equipment.weapon, equipment.shield),
      });
    if (own && isCoreEvent(event, 'player_graphic_applied') && event.sequenceId !== undefined)
      cues.push({ tick: event.tick, kind: 'graphic', sequenceIds: [event.sequenceId] });
    if (
      own &&
      event.type === 'spell_self_cast' &&
      typeof event.animationId === 'number' &&
      typeof event.spotAnimId === 'number'
    )
      cues.push({ tick: event.tick, kind: 'attack', sequenceIds: [event.animationId] });
    // The intro is the user's landing.
    if (actorId === PLAYER_ACTOR_ID && event.type === 'intro_started' && typeof event.animationSeqId === 'number')
      intro = { tick: event.tick, kind: 'intro', sequenceIds: [event.animationSeqId] };
    if (event.type === 'intro_completed') intro = undefined;
    if (!isCoreEvent(event, 'attack_started') || event.sourceId !== actorId) continue;
    const intent = playerAttackIntent(event, event.weaponId ?? equipment.weapon);
    attack = { tick: event.tick, kind: 'attack', sequenceIds: playerAttackSequenceIds(intent) };
  }
  if (intro) cues.push(intro);
  // After the flinch: the shove's own hit must not cut its knockback short.
  if (forcedMove) cues.push(forcedMove);
  if (attack) cues.push(attack);
  return cues;
}
