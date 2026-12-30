import { clonePlayerStats, type EffectType, RUN_ENERGY_MAX } from '../../types/playerState';
import type { NpcState, SimulationState } from '../../types/simulation';
import { isNpcTargetable } from '../actors/NpcActor';
import type { PlayerActor } from '../actors/PlayerActor';
import type { ActorId, DamageType } from '../actors/types';
import type { EffectiveCombatParams } from '../combat/weaponCombatData';
import { attackTargetIds, type GameEvent, isCoreEvent } from '../events/types';
import { PLAYER_ACTOR_ID } from '../players/playerIds';
import type { AttackInFlight, NextTick, ObservedPlayer, PartnerNpc, PartnerSelf, PartnerView, Tile } from './view';

/** One character's own data after a committed tick, as the engine holds it. */
export interface CharacterState {
  readonly actor: Readonly<
    Pick<
      PlayerActor,
      | 'id'
      | 'position'
      | 'alive'
      | 'vitals'
      | 'stats'
      | 'prayerState'
      | 'activePrayer'
      | 'boostPrayers'
      | 'inventory'
      | 'equipment'
      | 'cooldownTracks'
      | 'combatTimers'
      | 'activeEffects'
      | 'isRunEnabled'
      | 'runEnergy'
      | 'attackTarget'
      | 'attackInteractionActive'
    >
  >;
  /** The ground click still in force, which the engine's caller keeps. */
  readonly walkTarget: Tile | null;
  readonly nextAttackTick: number;
  /** `CombatSystem.getAppliedAttackSpeedup`. */
  readonly attackSpeedup: number;
  /** After the encounter's own changes to reach or speed. */
  readonly combat: Readonly<EffectiveCombatParams>;
  readonly next: NextTick;
  /** The scenery the encounter lets this character use now, by key. */
  readonly objects: readonly string[];
}

/**
 * One committed tick as the engine has it, for one character. It holds seeds, rolls and damage still to
 * come, so nothing that plays may read it: only {@link observeTick}, an encounter's `facts`, and the
 * judge of a scored fight.
 */
export interface PartnerTick {
  readonly state: SimulationState;
  readonly events: readonly GameEvent[];
  readonly self: CharacterState;
}

/** An attack that started this tick, once for each character it is at. Its animation shows who, at whom and in what style; not the roll. */
export interface ObservedAttack {
  readonly sourceId: ActorId;
  readonly targetId: ActorId;
  readonly style: DamageType;
  readonly lands: number;
}

/** What one tick showed: the view, the attacks started, and the encounter's own visible facts. */
export interface PartnerObservation<Facts> extends PartnerView {
  readonly attacks: readonly ObservedAttack[];
  readonly facts: Facts;
}

/** What `source` shows its character, following `before`, the view of the tick before it. */
export function observeTick<Facts>(
  source: PartnerTick,
  before: PartnerView | null,
  facts: Facts,
): PartnerObservation<Facts> {
  const { state, events, self } = source;
  const tick = state.currentTick;
  const attacks = events.flatMap((event): ObservedAttack[] =>
    isCoreEvent(event, 'attack_started')
      ? attackTargetIds(event).map((targetId) => ({
          sourceId: event.sourceId,
          targetId,
          style: event.style,
          lands: tick + (event.impactDelayTicks ?? 0),
        }))
      : [],
  );
  const inFlight = [
    ...(before?.self.inFlight ?? []),
    ...attacks
      .filter(({ sourceId }) => sourceId === self.actor.id)
      .map(({ targetId, lands }): AttackInFlight => ({ targetId, lands })),
  ].filter(({ lands }) => lands > tick);
  return {
    tick,
    self: selfOf(self, inFlight),
    party: playersIn(state).filter(({ id }) => id !== self.actor.id),
    // A character's own summon is no target of anyone's.
    npcs: state.npcs.filter((npc) => npc.ownerId === undefined && npc.hidden !== true).map((npc) => npcOf(npc, tick)),
    objects: [...self.objects],
    attacks,
    facts,
  };
}

const copy = ([x, y]: Tile): Tile => [x, y];

function selfOf(character: CharacterState, inFlight: readonly AttackInFlight[]): PartnerSelf {
  const { actor, combat, walkTarget } = character;
  const { combatTimers: timers } = actor;
  const effectTicks = (type: EffectType) =>
    actor.activeEffects.find((effect) => effect.type === type)?.ticksRemaining ?? 0;
  return {
    id: actor.id,
    tile: copy(actor.position),
    alive: actor.alive,
    hp: actor.vitals.hp,
    maxHp: actor.vitals.maxHp,
    prayerPoints: actor.prayerState.points,
    stats: clonePlayerStats(actor.stats),
    protection: actor.activePrayer,
    boosts: [...actor.boostPrayers],
    inventory: actor.inventory.map((slot) => (slot === null ? null : { ...slot })),
    equipment: { ...actor.equipment },
    itemCooldowns: { ...actor.cooldownTracks },
    timers: {
      markOfDarknessActiveTicks: timers.markOfDarknessActiveTicks,
      markOfDarknessCooldownTicks: timers.markOfDarknessCooldownTicks,
      saturatedHeartCooldownTicks: timers.saturatedHeartCooldownTicks,
      overloadTicks: effectTicks('overload'),
      prayerEnhanceTicks: effectTicks('prayer_enhance'),
      staminaTicks: effectTicks('stamina'),
    },
    running: actor.isRunEnabled && actor.runEnergy.energy > 0,
    runEnergy: Math.floor((100 * actor.runEnergy.energy) / RUN_ENERGY_MAX),
    next: { ...character.next },
    walkTarget: walkTarget === null ? null : copy(walkTarget),
    attackTarget: actor.attackTarget,
    attacking: actor.attackTarget !== null && actor.attackInteractionActive,
    nextAttackTick: character.nextAttackTick,
    attackSpeedup: character.attackSpeedup,
    attackSpeed: combat.attackSpeed,
    attackRange: combat.attackRange,
    meleeReach: combat.meleeReach ?? 'cardinal',
    inFlight,
  };
}

/** The user's character and every partner, as any of them looks to the others. */
function playersIn({ playerPosition, isAlive, partners = [] }: SimulationState): ObservedPlayer[] {
  return [
    { id: PLAYER_ACTOR_ID, tile: copy(playerPosition), alive: isAlive },
    ...partners.map(({ id, position, alive }) => ({ id, tile: copy(position), alive })),
  ];
}

function npcOf(npc: NpcState, tick: number): PartnerNpc {
  return {
    id: npc.id,
    archetype: npc.archetypeId,
    tile: copy(npc.position),
    size: npc.size,
    clickable: npc.alive && npc.hp > 0 && isNpcTargetable(npc, tick),
  };
}
