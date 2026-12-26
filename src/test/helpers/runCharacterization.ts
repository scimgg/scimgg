import type { EngineAction, SimulationEngine } from '../../core/SimulationEngine';
import { WorldState } from '../../core/WorldState';
import type { Coordinate } from '../../types/simulation';
import { canonical, fnv1a } from './canonicalDigest';

/** One tick's inputs, applied before it advances. */
export interface RecordedInput {
  /** A ground click: drops the attack target and walks there, as a click on a tile does. */
  readonly walk?: Coordinate;
  readonly actions?: readonly EngineAction[];
}

/** Everything a run did, one digest per kind of output, so a failure says which kind moved. */
export interface RunCharacterization {
  readonly ticks: number;
  /** The published state and the player actor behind it, every tick. */
  readonly state: string;
  readonly damage: string;
  /** Every game event, in order and with its id. */
  readonly events: string;
  readonly log: string;
  /** How many combat rolls each tick drew. */
  readonly draws: string;
}

/** One line per tick and kind, for finding the first tick two runs part on. */
export type CharacterizationTrace = Readonly<Record<'state' | 'damage' | 'events' | 'log' | 'draws', string[]>>;

/**
 * Plays recorded inputs on a run that has just started and digests everything it produced. Unlike the
 * replay compatibility digests, which leave out presentation so that a visual change needs no replay
 * bump, this one covers it all: it is for a change that must alter nothing.
 */
export function characterizeRun(
  engine: SimulationEngine,
  ticks: number,
  inputAt: (tick: number, engine: SimulationEngine) => RecordedInput | undefined,
): { readonly summary: RunCharacterization; readonly trace: CharacterizationTrace } {
  const world: unknown = Reflect.get(engine, 'worldState');
  if (!(world instanceof WorldState)) throw new Error('Expected world');
  let draws = 0;
  const combatRandom = Reflect.get(engine, 'combatRandom') as () => number;
  Reflect.set(engine, 'combatRandom', () => {
    draws += 1;
    return combatRandom();
  });

  const trace: CharacterizationTrace = { state: [], damage: [], events: [], log: [], draws: [] };
  let damageSeen = 0;
  let logSeen = 0;
  const record = (): void => {
    const { damageHistory, eventLog, ...state } = engine.getState();
    trace.state.push(canonical({ state, player: world.getPlayer(), hits: world.pendingHits }));
    trace.damage.push(canonical(damageHistory.slice(damageSeen)));
    trace.events.push(canonical(engine.getLastTickEvents()));
    trace.log.push(canonical(eventLog.slice(logSeen)));
    trace.draws.push(String(draws));
    damageSeen = damageHistory.length;
    logSeen = eventLog.length;
  };
  record();

  let walkTarget: Coordinate | null = null;
  let played = 0;
  for (let tick = 1; tick <= ticks; tick++) {
    const input = inputAt(tick, engine);
    if (input?.walk) {
      engine.applyAction({ type: 'ctrlClick', ctrlKey: false });
      engine.applyAction({ type: 'attackTarget', targetId: null });
      walkTarget = input.walk;
    }
    for (const action of input?.actions ?? []) {
      if (action.type === 'attackTarget' || action.type === 'manualCast' || action.type === 'npcInteraction') {
        walkTarget = null;
      }
      engine.applyAction(action);
    }
    const before = engine.currentTick;
    engine.advanceTick(walkTarget ?? engine.playerPosition);
    if (engine.currentTick === before) break;
    if (engine.didLastTickDiscardWalkTarget()) walkTarget = null;
    played += 1;
    record();
  }
  const digest = (lines: readonly string[]): string => fnv1a(lines.join('\n'));
  return {
    summary: {
      ticks: played,
      state: digest(trace.state),
      damage: digest(trace.damage),
      events: digest(trace.events),
      log: digest(trace.log),
      draws: digest(trace.draws),
    },
    trace,
  };
}
