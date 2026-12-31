import type { TrainingSessionView } from '../sessionView';

/** What the opponent did to the learner this lap, in words, and what to do about it. The room stays while either is empty. */
export function LapCheck({ check: { state, happened, answer } }: { check: NonNullable<TrainingSessionView['check']> }) {
  return (
    <p className="ts-check" data-state={state}>
      <b>{happened}</b> <span>{answer}</span>
    </p>
  );
}
