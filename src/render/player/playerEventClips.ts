import type { ActorId } from '../../core/actors/types';
import { type GameEvent, isCoreEvent } from '../../core/events/types';
import { eventPlayerActorId } from '../../core/players/playerIds';
import type { AnimationSystem } from '../core/animation';
import { type PlayerAttackIntent, playerAttackIntent, playerAttackSequenceIds } from '../core/replayPrimaryCues';
import type { PlayerAnimationController } from './PlayerAnimationController';
import { firstFrameBasedSequence, frameBasedSequence } from './playerBody';

const load = (system: AnimationSystem | null, seqId: number) => (system ? frameBasedSequence(system, seqId) : null);

/**
 * Live play's clips for one player, the user's character or a simulated partner: queues what it eats, casts,
 * is hit by, is shoved by and attacks with on its controller. In replay the same events reach a body as
 * `describePlayerPrimaryEvents` cues.
 */
export class PlayerEventClips {
  private forcedMove: { readonly sequenceId: number; readonly stumble: boolean } | null = null;
  private attack: PlayerAttackIntent | null = null;

  constructor(private readonly actorId: ActorId) {}

  /** Queues the clips that play in event order; a shove's and an attack's wait for {@link flush}. */
  read(
    events: readonly GameEvent[],
    controller: PlayerAnimationController | null,
    system: AnimationSystem | null,
  ): void {
    for (const event of events) {
      // Flinch on every incoming hit, including blocked/zero-damage ones — OSRS
      // schedules the defend animation from the attacker and never gates it on
      // damage. Whether it actually plays is decided by the controller's
      // forcedPriority arbitration, which keeps it from cutting off an attack.
      if (isCoreEvent(event, 'hit_applied') && event.targetId === this.actorId) controller?.triggerBlock();
      // The weapon comes from the event, so a swap on the tick of an attack plays the new weapon's.
      if (isCoreEvent(event, 'attack_started') && event.sourceId === this.actorId)
        this.attack = playerAttackIntent(event, event.weaponId);
      if (eventPlayerActorId(event) !== this.actorId) continue;
      if (isCoreEvent(event, 'player_forced_move') && event.sequenceId !== undefined)
        this.forcedMove = { sequenceId: event.sequenceId, stumble: event.stumble === true };
      if (event.type === 'item_consumed') controller?.triggerConsume();
      if (isCoreEvent(event, 'player_graphic_applied') && event.sequenceId !== undefined) {
        const sequence = load(system, event.sequenceId);
        if (sequence) controller?.triggerGraphicSequence(sequence);
      }
      if (
        event.type === 'spell_self_cast' &&
        typeof event.animationId === 'number' &&
        typeof event.spotAnimId === 'number'
      ) {
        const sequence = load(system, event.animationId);
        if (sequence) controller?.triggerAttackWithSequence(sequence);
      }
    }
  }

  /**
   * Queues the shove, after the tick's events so its own hit (a later flinch) cannot cut it, then the
   * attack. An attack waits for a body still loading, and its sequence is looked up only then.
   */
  flush(controller: PlayerAnimationController | null, system: AnimationSystem | null): void {
    const forcedMove = this.forcedMove;
    const attack = this.attack;
    this.forcedMove = null;
    if (!controller) return;
    this.attack = null;
    const shove = forcedMove && load(system, forcedMove.sequenceId);
    if (shove && forcedMove.stumble) controller.triggerStumble(shove);
    else if (shove) controller.triggerKnockback(shove);
    if (!attack) return;
    const sequence = system && firstFrameBasedSequence(system, playerAttackSequenceIds(attack));
    if (sequence) controller.triggerAttackWithSequence(sequence);
    else if (attack.kind === 'weapon') controller.triggerAttack();
  }

  reset(): void {
    this.forcedMove = null;
    this.attack = null;
  }
}
