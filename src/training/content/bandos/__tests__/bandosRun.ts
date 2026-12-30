import { GRAARDOR_ACTOR_ID } from '../../../../encounters/bandos/BandosEncounter';
import type { ObjTypeLoader } from '../../../../rs/config/objtype/ObjTypeLoader';
import { plainEngineFor } from '../../../__tests__/testEngine';
import { TrainingDriver } from '../../../driver';
import type { Sample, Situation, Tech, TickInput, Tile } from '../../../model';
import { bandosState, shotAtGraardor } from '../binding';

/** One committed tick of a scripted Bandos run, what the proofs compare. */
export interface Row {
  readonly tick: number;
  readonly player: Tile;
  readonly graardor: Tile | null;
  readonly graardorAlive: boolean;
  readonly shot: boolean;
  readonly bossAttack: boolean;
  readonly pending: string | null;
  readonly died: readonly string[];
  /** Attacks started on the player this tick, by source id. */
  readonly attacksOnPlayer: readonly string[];
  readonly prayer: string | null;
  readonly sergeantSpawnTick: number | null;
}

function rowOf(sample: Sample): Row {
  const graardor = sample.state.npcs.find((npc) => npc.id === GRAARDOR_ACTOR_ID);
  const state = bandosState(sample);
  return {
    tick: sample.tick,
    player: [sample.state.playerPosition[0], sample.state.playerPosition[1]],
    graardor: graardor === undefined ? null : [graardor.position[0], graardor.position[1]],
    graardorAlive: graardor?.alive === true,
    shot: shotAtGraardor(sample),
    bossAttack: state?.lastBossAttack?.launchTick === sample.tick,
    pending: sample.pendingLocInteraction,
    died: sample.events.flatMap((event) => (event.type === 'actor_died' ? [String(event.actorId)] : [])),
    attacksOnPlayer: sample.events.flatMap((event) =>
      event.type === 'attack_started' && event.targetId === 'player' ? [String(event.sourceId)] : [],
    ),
    prayer: sample.state.activePrayer,
    sergeantSpawnTick: state?.sergeantSpawnTick ?? null,
  };
}

/**
 * `situation` played from tick zero with `inputs` (by absolute tick, the prefix's own included) through
 * `through`, on the lesson's engine with the game's item stats: one row per committed tick.
 */
export function playInputs(
  lesson: Tech,
  situation: Situation,
  inputs: readonly TickInput[],
  through: number,
  itemStats: ObjTypeLoader,
): Row[] {
  const tech = { ...lesson, situation: { ...situation, prefix: [], throughTick: 0 } };
  const engine = plainEngineFor(tech, itemStats);
  const driver = new TrainingDriver(engine);
  driver.applySituation(tech);
  const rows: Row[] = [];
  for (let tick = 1; tick <= through; tick++) {
    for (const input of inputs) if (input.beforeTick === tick) driver.apply(input.input);
    const sample = driver.advance();
    if (sample === null) break;
    rows.push(rowOf(sample));
  }
  return rows;
}
