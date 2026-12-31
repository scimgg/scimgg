import type { ObjTypeLoader } from '../../../../rs/config/objtype/ObjTypeLoader';
import { plainEngineFor } from '../../../__tests__/testEngine';
import { TrainingDriver } from '../../../driver';
import type { Sample, Situation, TakeInput, Tech, TickInput } from '../../../model';
import { retainSample } from '../../../sample';
import { walkTo } from '../../../tech';
import {
  attackPart,
  clawSpecial,
  handDefeated,
  headAttacked,
  headTurned,
  type OlmWall,
  playerAttack,
} from '../binding';
import { shownPortal } from '../drills';
import { type StandardLabel, standardTile } from '../standardTiles';

/**
 * A learner who knows only what the melee lessons say: back to the start, off to the hand on Olm's claw
 * special, the hand on his next attack, two swings, and the lap from there. They go by what they see (his
 * head, his claw, the portal, their own swings and tiles) and count nothing. Written out here, not read from
 * the lessons' routes.
 */

export interface MeleeFight {
  readonly samples: readonly Sample[];
  /** The ticks of the claw specials they started back in on. */
  readonly cues: readonly number[];
  /** The tick a lap was finished: Olm turned back to the melee hand with the lance swung on the way; null when none was. */
  readonly back: number | null;
}

export interface MeleeLearnerOptions {
  readonly wall: OlmWall;
  readonly situation: Situation;
  readonly itemStats: ObjTypeLoader | null;
  readonly through: number;
  /** Clicks made for them, by tick; they take over after `lostOn`. */
  readonly played?: readonly TickInput[];
  readonly lostOn: number;
  /** Ticks late they set off on the claw special. */
  readonly slow?: number;
  /** They go on swinging at the start while they wait. */
  readonly swings?: true;
  /** What sends them to the hand in place of the claw special. */
  readonly cue?: (sample: Sample) => boolean;
}

type Doing =
  | 'lost'
  | 'setting off'
  | 'waiting for his attack'
  | 'swinging'
  | 'running past'
  | 'coming back'
  | 'running back';

const sees = (sample: Sample) => clawSpecial(sample) !== null;

export function playMelee(options: MeleeLearnerOptions): MeleeFight {
  const { wall, situation, lostOn, slow = 0, cue = sees } = options;
  const lesson = { id: 'olm-melee-learner', situation } as unknown as Tech;
  const driver = new TrainingDriver(plainEngineFor(lesson, options.itemStats));
  const samples: Sample[] = [retainSample(driver.applySituation(lesson).sample)];
  const cues: number[] = [];
  const HIT = attackPart('melee');
  const run = (label: StandardLabel) => walkTo(standardTile(wall, label));
  const on = (sample: Sample, label: StandardLabel) =>
    `${sample.state.playerPosition}` === `${standardTile(wall, label)}`;
  const going = (sample: Sample, [x, y]: readonly [number, number]) =>
    !sample.attacking && sample.walkTarget?.[0] === x && sample.walkTarget[1] === y;

  let doing = 'lost' as Doing;
  let swung = 0;
  let off = 0;

  const next = (sample: Sample): TakeInput | null => {
    const portal = shownPortal(sample);
    if (portal !== null) {
      doing = 'lost';
      const at: readonly [number, number] = [portal.x, portal.y];
      return `${sample.state.playerPosition}` === `${at}` || going(sample, at) ? null : walkTo([...at]);
    }
    // Whatever they were doing, his claw special is where the lap starts again.
    if ((doing === 'lost' || doing === 'running back') && cue(sample)) {
      cues.push(sample.tick);
      doing = 'setting off';
      off = sample.tick + slow;
    }
    if (doing === 'setting off') {
      if (sample.tick < off) return headAttacked(sample) && sample.tick > cues[cues.length - 1] ? HIT : null;
      doing = 'waiting for his attack';
      return run('Thumb');
    }
    const swings = playerAttack(sample, 'melee');
    const turn = headTurned(sample);
    if (doing === 'waiting for his attack') {
      if (headAttacked(sample)) {
        doing = 'swinging';
        swung = 0;
        return HIT;
      }
      if (turn !== null) doing = 'lost';
    } else if (doing === 'swinging') {
      // He may turn to them here, from the middle. Turning away from them, he will see them past it.
      if (headAttacked(sample) || turn?.to === 'MIDDLE') doing = 'lost';
      else if (swings && ++swung === 2) {
        doing = 'running past';
        return run('Mage Mid / Turn');
      }
    } else if (doing === 'running past') {
      if (headAttacked(sample) || turn !== null) doing = 'lost';
      else if (on(sample, 'Mage Mid / Turn')) {
        doing = 'coming back';
        return HIT;
      }
    } else if (doing === 'coming back') {
      if (headAttacked(sample)) doing = 'lost';
      else if (swings) {
        doing = 'running back';
        return run('Pinky');
      }
    } else if (doing === 'running back' && headAttacked(sample)) doing = 'lost';
    if (doing !== 'lost') return null;
    if (!on(sample, 'Pinky')) return going(sample, standardTile(wall, 'Pinky')) ? null : run('Pinky');
    return options.swings && !sample.attacking ? HIT : null;
  };

  let back: number | null = null;
  for (let tick = samples[0].tick + 1; tick <= options.through && back === null; tick++) {
    const sample = samples[samples.length - 1];
    if (handDefeated(sample, 'melee')) break;
    const inputs: TakeInput[] = (options.played ?? [])
      .filter((each) => each.beforeTick === tick)
      .map((each) => each.input);
    const click = tick > lostOn ? next(sample) : null;
    if (click !== null) inputs.push(click);
    for (const input of inputs) driver.apply(input);
    const advanced = driver.advance();
    if (advanced === null) break;
    samples.push(retainSample(advanced));
    if (doing === 'running back' && headTurned(advanced)?.to === 'RIGHT') back = tick;
  }
  return { samples, cues, back };
}
