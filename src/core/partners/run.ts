import type { ActorId } from '../actors/types';
import { type PlayerInput, PlayerInputDriver } from '../playerInput';
import { PLAYER_ACTOR_ID } from '../players/playerIds';
import type { SimulationEngine } from '../SimulationEngine';
import { type PartnerCertification, PartnerJudge, type PartnerScore, type PlayedRole } from './judge';
import type { PartnerTick } from './observation';
import type { PartnerControllerInstance } from './partner';
import type { Tile } from './view';

/**
 * Plays `character` in the user's place, from the engine's current tick until the encounter completes, the
 * character dies or `maxTicks` have been played, and scores it: how a role is proven without a screen. The
 * engine is a run that has just started; whoever built it chose the seeds and the loadout.
 */
export function runPartner(options: {
  readonly engine: SimulationEngine;
  readonly character: PartnerControllerInstance;
  readonly certification: PartnerCertification;
  /** What it is judged as. */
  readonly role: PlayedRole;
  readonly maxTicks: number;
  /** Called with each tick observed and the inputs it was answered with, before they are applied. */
  readonly onTick?: (tick: PartnerTick, inputs: readonly PlayerInput[]) => void;
  /** Called after every tick played, the one the character died on included. */
  readonly onPlayed?: (tick: PartnerTick) => void;
}): PartnerScore {
  const { engine, onTick, onPlayed } = options;
  const judge = new PartnerJudge(options.character, options.certification, options.role);
  const player = new PlayerInputDriver(engine);
  const lastTick = engine.currentTick + options.maxTicks;
  let source = characterTick(engine, PLAYER_ACTOR_ID, null);
  // As the engine plays a partner: shown every tick it is alive for, and nothing once it is dead.
  while (source.self.actor.alive) {
    judge.observe(source);
    if (source.state.encounterOutcome.phase === 'victory' || engine.currentTick >= lastTick) break;
    const inputs = judge.decide();
    onTick?.(source, inputs);
    for (const input of inputs) player.apply(input);
    if (!player.advance(source.self.actor.position)) break;
    source = characterTick(engine, PLAYER_ACTOR_ID, player.walkTarget);
    onPlayed?.(source);
  }
  if (!source.self.actor.alive) judge.observeDeath(source);
  return judge.score(engine.getState());
}

/** The tick `engine` just played, as whoever plays `actorId` is shown it. */
export function characterTick(engine: SimulationEngine, actorId: ActorId, walkTarget: Tile | null): PartnerTick {
  return {
    state: engine.getState(),
    events: engine.getLastTickEvents(),
    self: { ...engine.getCharacterState(actorId), walkTarget },
  };
}
