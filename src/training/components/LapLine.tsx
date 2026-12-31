import type { ReactNode } from 'react';
import type { LapView } from '../sessionView';

/** Start the row at the lesson's first part, even when the printed sign wraps.
 * Watch can use its seekable steps in this same slot. */
export function LapLine({ lap, steps, children }: { lap: LapView; steps?: ReactNode; children?: ReactNode }) {
  const { parts, current, next, state, reason, start } = lap;
  const part = current === null ? null : parts[current];
  return (
    <section className="ts-lap" aria-label="Cycle" data-state={state}>
      {steps ?? (
        <div className="ts-sequence">
          {[...parts.slice(start), ...parts.slice(0, start)].map(({ label }) => (
            <span
              className="ts-lap__part"
              key={label}
              data-current={label === part?.label || undefined}
              aria-current={label === part?.label ? 'step' : undefined}
            >
              {label}
            </span>
          ))}
        </div>
      )}
      <div className="ts-lap__readout">
        {part ? (
          <>
            <span className="ts-lap__count">
              Casts:{' '}
              <b>
                {part.done} of {part.casts}
              </b>
              <span className="ts-lap__casts" aria-hidden="true">
                {Array.from({ length: part.casts }, (_, cast) => (
                  // biome-ignore lint/suspicious/noArrayIndexKey: fixed positions in the part's cast count.
                  <i key={cast} data-done={cast < part.done || undefined} />
                ))}
              </span>
            </span>
            {state === 'setup' && <span>Start at {parts[start].label}.</span>}
            {state === 'repeat' && <span>Back to {part.label}.</span>}
            {next !== null && (
              <span>
                Next: <b>{parts[next].label}</b>
              </span>
            )}
          </>
        ) : (
          <>
            <b>Off track</b>
            <span>Restart to try the cycle again.</span>
          </>
        )}
      </div>
      <div className="ts-lap__cue">{children ?? (part ? part.live : reason)}</div>
    </section>
  );
}
