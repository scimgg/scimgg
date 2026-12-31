import { useCallback, useRef, useState } from 'react';
import type { LessonLaunch, LessonSelection, PendingLeave } from '../training/lessonLaunch';

export interface LessonLaunchOptions {
  /**
   * The live fight, lesson or tour a destructive launch would end, by name (`PendingLeave.current`);
   * null when nothing live runs.
   */
  readonly protectedActivity: string | null;
  /** Whether `launch` would end the protected activity; a tour's own start only resumes it. */
  readonly ends: (launch: LessonLaunch) => boolean;
  /** Where `launch` goes and what it does there, for the confirmation. */
  readonly describe: (launch: LessonLaunch) => Pick<PendingLeave, 'destination' | 'action'>;
  /** Starts `launch`, protection already settled. */
  readonly perform: (launch: LessonLaunch) => void;
  /** Shows `selection`'s held opening (null: none). Never called while something live runs. */
  readonly preview: (selection: LessonSelection | null) => void;
}

export interface LessonLaunchControls {
  /** The launch waiting on the learner's confirmation, as the picker words it; null when none. */
  readonly pendingLeave: PendingLeave | null;
  readonly onLaunch: (launch: LessonLaunch) => void;
  readonly onSelectLesson: (selection: LessonSelection | null) => void;
  /** Starts exactly the launch {@link pendingLeave} names. */
  readonly onConfirmLeave: () => void;
  /** Drops the pending launch; nothing else changes. */
  readonly onCancelLeave: () => void;
}

/**
 * The Lessons surface's launches, with leave protection: a launch that would end something live
 * (the player's fight, a lesson, a tour) waits for one confirmation naming what ends, where it goes
 * and what it does. Cancel changes nothing; Confirm starts exactly that launch. A newer launch replaces
 * the waiting one, and a change of selection drops it, so a confirmation never starts something the
 * learner has since moved away from. Selecting a lesson is never a launch: it shows the held opening
 * only while nothing live runs, and otherwise does nothing at all.
 */
export function useLessonLaunch(options: LessonLaunchOptions): LessonLaunchControls {
  const latest = useRef(options);
  latest.current = options;
  const [pending, setPendingState] = useState<{ readonly launch: LessonLaunch; readonly leave: PendingLeave } | null>(
    null,
  );
  // Read at once: a confirm in the same handler as a newer launch sees the newer one.
  const pendingRef = useRef(pending);
  const setPending = useCallback((next: typeof pending) => {
    pendingRef.current = next;
    setPendingState(next);
  }, []);

  const onLaunch = useCallback(
    (launch: LessonLaunch) => {
      const { protectedActivity, ends, describe, perform } = latest.current;
      if (protectedActivity !== null && ends(launch)) {
        setPending({ launch, leave: { current: protectedActivity, ...describe(launch) } });
        return;
      }
      if (pendingRef.current !== null) setPending(null);
      perform(launch);
    },
    [setPending],
  );
  const onConfirmLeave = useCallback(() => {
    const waiting = pendingRef.current;
    if (waiting === null) return;
    setPending(null);
    latest.current.perform(waiting.launch);
  }, [setPending]);
  const onCancelLeave = useCallback(() => {
    if (pendingRef.current !== null) setPending(null);
  }, [setPending]);
  const onSelectLesson = useCallback(
    (selection: LessonSelection | null) => {
      if (pendingRef.current !== null) setPending(null);
      const { protectedActivity, preview } = latest.current;
      if (protectedActivity !== null) return;
      preview(selection);
    },
    [setPending],
  );
  return { pendingLeave: pending?.leave ?? null, onLaunch, onSelectLesson, onConfirmLeave, onCancelLeave };
}
