/** What the scene shows, as far as how it got there matters. */
export interface ShownScene {
  /** Training holds the run: only its displays cut between ticks that a player never saw play. */
  readonly training: boolean;
  readonly attempt: number;
  readonly shown: 'live' | 'replay' | 'training-frame';
  readonly tick: number;
}

/**
 * Whether the scene shows its tick finished rather than playing the movement that led to it. Training
 * cuts to a tick where a fight only ever arrives at one: a lesson's opening (the end of a quiet seek),
 * a replay, a seek or a step back, a restored frame. The movement of such a tick is not part of what is
 * shown, so playing it would send actors back to where they came from and have them walk it again.
 * Every actor stands where the tick left it, until the next tick moves it on.
 *
 * A tick that follows the one shown plays as ever, whether live or as a frame. So does the live clock
 * catching up over several ticks. The answer for a tick stands while it is shown, also as Watch hands a
 * frame over to the live fight on the same tick.
 */
export class SceneArrival {
  private last: ShownScene | null = null;
  private settled = false;

  /** For the scene shown now; the same scene again gives the same answer. */
  next(scene: ShownScene): boolean {
    const last = this.last;
    this.last = scene;
    this.settled = scene.training && scene.shown !== 'replay' && this.settles(last, scene);
    return this.settled;
  }

  private settles(last: ShownScene | null, scene: ShownScene): boolean {
    if (last === null) return true;
    const newAttempt = scene.attempt !== last.attempt;
    // On one tick, only a fight replaced under the player is a cut; a frame shown is played on from.
    if (scene.tick === last.tick) return newAttempt && last.shown === 'live' ? true : this.settled;
    if (newAttempt) return true;
    if (scene.tick === last.tick + 1) return false;
    return scene.shown === 'training-frame' || last.shown === 'training-frame';
  }
}
