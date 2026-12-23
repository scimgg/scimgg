import { useState } from 'react';

export interface SentInputPreview<T> {
  readonly get: () => T | undefined;
  /** Shows `value` until the returned callback retires it, unless a newer click has replaced it. */
  readonly show: (value: T) => () => void;
  readonly reset: () => void;
}

function createSentInputPreview<T>(onChange?: () => void): SentInputPreview<T> {
  let value: T | undefined;
  let sequence = 0;
  return {
    get: () => value,
    show: (next) => {
      sequence += 1;
      const shown = sequence;
      const changed = !Object.is(value, next);
      value = next;
      if (changed) onChange?.();
      return () => {
        // An earlier server arrival must not clear a newer click still in flight.
        if (sequence !== shown) return;
        value = undefined;
        onChange?.();
      };
    },
    reset: () => {
      sequence += 1;
      if (value === undefined) return;
      value = undefined;
      onChange?.();
    },
  };
}

/**
 * A sent input's preview, held until the server answers, without rendering its host: `onChange` tells
 * whatever draws it, and a preview read every animation frame (the walk destination) needs none. Showing
 * the value already shown takes over its retirement but is no change.
 * The object is stable, and keeps the first `onChange` it is given.
 */
export function useSentInputPreview<T>(onChange?: () => void): SentInputPreview<T> {
  const [preview] = useState(() => createSentInputPreview<T>(onChange));
  return preview;
}
