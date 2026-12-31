import type { ObjTypeLoader } from '../../../../rs/config/objtype/ObjTypeLoader';
import { plainEngineFor } from '../../../__tests__/testEngine';
import { TrainingDriver } from '../../../driver';
import type { Sample, Situation, TakeInput, Tech, TickInput, Tile } from '../../../model';
import { retainSample } from '../../../sample';
import { beforeTick, walkTo } from '../../../tech';
import { attackPart, handDefeated, headAttacked, headFacing, headTurned, type OlmWall } from '../binding';
import { lapEnds } from '../mageLap';
import { type StandardLabel, standardTile } from '../standardTiles';

/**
 * A learner who knows only what the two lap lessons say: the lap, read off Olm's head after each second cast,
 * and the way back into it: on the start, his next turn or attack is a 4, and the hand is clicked on the 3 after it.
 * It sees no roll, timer or special. Written out here, not read from the lessons' routes.
 */

export interface LapFight {
  readonly samples: readonly Sample[];
  /** Every click made, by tick. */
  readonly inputs: readonly TickInput[];
  /** The ticks a lap ended on: its last cast, as Olm turned back to the middle. */
  readonly laps: readonly number[];
  /** The ticks of the turns and attacks they started a lap from. */
  readonly cues: readonly number[];
}

export interface LapOptions {
  readonly wall: OlmWall;
  readonly situation: Situation;
  readonly itemStats: ObjTypeLoader | null;
  readonly through: number;
  /** One slip: `click` made before tick `on` in place of what the lap asks, then nothing until they give the lap up. */
  readonly slip?: { readonly on: number; readonly click: TakeInput | null };
  /** Absent, they start in the lap; else they give it up at once. */
  readonly lost?: true;
  /** Ticks off the count they start a lap again, and go on from there. */
  readonly off?: number;
  /** The tick of the first cast of a lap they are about to start, waiting on the start for it. */
  readonly startsOn?: number;
  /** Changed on the way: every click as they make it (walking, say). */
  readonly as?: (input: TakeInput) => TakeInput;
  readonly before?: readonly TickInput[];
  /** Where they run after the second cast, and cast a third time on the way: the lessons' own tile unless given. */
  readonly back?: Tile;
  /** They stop at the end of this many laps after the slip. */
  readonly stopAfter?: number;
}

/** The lap's clock as it begins: Olm acts first on tick 8, as if the lap had been counted from tick 4. */
const FIRST_LAP_FROM = 4;
/** How long a slip goes unnoticed. */
const NOTICES_AFTER = 3;

export function playLaps(options: LapOptions): LapFight {
  const { wall, situation, slip, as = (input: TakeInput) => input } = options;
  const lesson = { id: 'olm-lap-learner', situation } as unknown as Tech;
  const driver = new TrainingDriver(plainEngineFor(lesson, options.itemStats));
  const samples: Sample[] = [retainSample(driver.applySituation(lesson).sample)];
  const inputs: TickInput[] = [];
  const laps: number[] = [];
  const cues: number[] = [];
  const HIT = attackPart('mage');
  const run = (label: StandardLabel) => walkTo(standardTile(wall, label));
  const start = standardTile(wall, 'Pinky');
  const back = walkTo(options.back ?? standardTile(wall, 'Third cast'));
  const on = (sample: Sample, [x, y]: readonly [number, number]) =>
    sample.state.playerPosition[0] === x && sample.state.playerPosition[1] === y;

  /** The action the lap is counted from; null while waiting for one. */
  let from: number | null =
    options.startsOn !== undefined ? options.startsOn - 4 : options.lost ? null : FIRST_LAP_FROM;
  let splashed = false;
  let afterSlip = 0;

  /** The click before the next tick, seeing `sample`. */
  const next = (sample: Sample): TakeInput | null => {
    if (from !== null) {
      const at = sample.tick - from;
      // The lap's end is the next one's start. Seeing him attack, or not turn, they give the lap up.
      if (at === (splashed ? 16 : 12)) {
        if (!lapEnds.matches(sample)) from = null;
        else {
          from = sample.tick;
          splashed = false;
        }
      } else if (at === 4 && headFacing(sample) !== 'RIGHT') from = null;
      else if (at === 8) {
        if (headFacing(sample) === 'RIGHT') from = null;
        splashed = headFacing(sample) === 'MIDDLE';
      } else if (at === 12 && headFacing(sample) !== 'LEFT') from = null;
    }
    if (from === null) {
      if (!on(sample, start)) {
        const [x, y] = sample.walkTarget ?? [];
        return x === start[0] && y === start[1] && !sample.attacking ? null : walkTo(start);
      }
      if (headTurned(sample) === null && !headAttacked(sample)) return null;
      cues.push(sample.tick);
      from = sample.tick + (options.off ?? 0);
      splashed = false;
    }
    switch (sample.tick - from + 1) {
      case 1:
        return on(sample, start) ? null : run('Pinky');
      case 5:
        return run('Mage Mid / Turn');
      case 4:
      case 8:
        return HIT;
      case 9:
        return splashed ? run('Mage Far') : back;
      case 12:
        return splashed ? back : HIT;
      case 16:
        return HIT;
      default:
        return null;
    }
  };

  for (let tick = samples[0].tick + 1; tick <= options.through; tick++) {
    const sample = samples[samples.length - 1];
    if (handDefeated(sample, 'mage')) break;
    const slipping = slip !== undefined && tick >= slip.on && tick < slip.on + NOTICES_AFTER;
    if (slipping) from = null;
    const click = slipping ? (tick === slip.on ? slip.click : null) : next(sample);
    for (const input of [
      ...(options.before ?? []).filter((each) => each.beforeTick === tick).map((each) => each.input),
      ...(click === null ? [] : [as(click)]),
    ]) {
      driver.apply(input);
      inputs.push(beforeTick(tick, input));
    }
    const advanced = driver.advance();
    if (advanced === null) break;
    samples.push(retainSample(advanced));
    if (lapEnds.matches(advanced)) {
      laps.push(tick);
      if (slip === undefined || tick >= slip.on + NOTICES_AFTER) afterSlip += 1;
      if (afterSlip === options.stopAfter) break;
    }
  }
  return { samples, inputs, laps, cues };
}
