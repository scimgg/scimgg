import type { ActiveSetupFilter } from './model';

/**
 * What the Lessons surface asks the app to start. Selecting a row is never a launch; each of these
 * comes from a deliberate action (Play, Guided, Drill, a tour's start), and may first need the
 * leave confirmation when it would replace a live fight, lesson or tour.
 */
export type LessonLaunch =
  | {
      readonly kind: 'example';
      readonly techId: string;
      readonly variation?: number;
      readonly filter?: ActiveSetupFilter | null;
      /** Play at once; otherwise open on the held opening. */
      readonly play?: boolean;
      /** Restores this paused example, held paused on its frame (its own variation); `play` is ignored. */
      readonly resume?: ExampleBookmark;
    }
  | {
      readonly kind: 'practice';
      readonly techId: string;
      readonly mode: 'guided' | 'drill';
      /**
       * The world of the example shown where this was pressed: practice plays its setup, never told
       * which of that setup's worlds it was. Absent, the example last shown of the lesson.
       */
      readonly variation?: number;
      readonly filter?: ActiveSetupFilter | null;
      /** The way back from offered practice ({@link LessonReturn}): the confirmation names the setup too. */
      readonly back?: true;
    }
  | { readonly kind: 'tour'; readonly tourId: string };

/** The lesson the Lessons surface has selected, for its held preview; null when none. */
export interface LessonSelection {
  readonly techId: string;
  readonly variation?: number;
  readonly filter?: ActiveSetupFilter | null;
  /**
   * Opens the lesson at its beginning, leaving its paused example (`ExampleBookmark`) alone: Continue,
   * Next and Start here. Absent, a lesson with a paused example is restored there.
   */
  readonly fromStart?: boolean;
}

/**
 * The run a learner left for practice a miss offered: where "Back to" goes. It starts that lesson again
 * in its mode and on its setup, never at the old playhead. One at a time, kept for the running app
 * session only (never stored).
 */
export interface LessonReturn {
  readonly techId: string;
  readonly title: string;
  readonly mode: 'guided' | 'drill';
  /** The example it was shown on, by index: a start from it plays the same setup. */
  readonly variation: number;
  readonly filter?: ActiveSetupFilter;
  /** What the learner calls that setup ("West wall"); null for a lesson without one. */
  readonly setup: string | null;
}

/**
 * A lesson's paused example, kept for the running app session only (never stored): the latest pause
 * of each lesson, restored held paused on exactly this frame of exactly this world.
 */
export interface ExampleBookmark {
  readonly techId: string;
  /** The lesson's `goalVersion` when paused: another one makes the bookmark stale. */
  readonly goalVersion: number;
  readonly variation: number;
  /** Committed transport frame (TransportView.position), not a percentage. */
  readonly position: number;
}

/** An inline leave confirmation: the first destructive launch while something live runs. */
export interface PendingLeave {
  /** The live activity that would end, e.g. "your fight" or "Run the full 4:1 cycle". */
  readonly current: string;
  /** Where the launch goes. */
  readonly destination: string;
  /** What the launch does there, e.g. "Drill" or "Play example". */
  readonly action: string;
}
