import { interpolateCursor } from '../components/replayCursorProjection';
import type { ReplayCursorSample, ReplayRecorderData } from '../core/ReplayRecorder';
import { isReplayTrackAvailable } from '../core/replayCaptureCoverage';

export function clipReplayCursorSamples(
  data: ReplayRecorderData,
  window: { readonly startMs: number; readonly endMs: number },
): readonly ReplayCursorSample[] {
  const { startMs, endMs } = window;
  const track = {
    samples: data.cursorSamples.filter((sample) => isReplayTrackAvailable(data.capture, 'cursorSamples', sample.tMs)),
    clicks: data.cursorClicks.filter((click) => isReplayTrackAvailable(data.capture, 'cursorClicks', click.tMs)),
    presentationSamples: data.presentationSamples,
  };
  const times = new Set([startMs, endMs]);
  for (const samples of [track.samples, track.clicks]) {
    for (const sample of samples) if (sample.tMs > startMs && sample.tMs < endMs) times.add(sample.tMs);
  }
  const lastAt = <Sample extends { readonly tMs: number }>(
    samples: readonly Sample[],
    time: number,
  ): Sample | undefined => {
    let lower = 0;
    let upper = samples.length;
    while (lower < upper) {
      const middle = Math.floor((lower + upper) / 2);
      if ((samples[middle]?.tMs ?? Infinity) <= time) lower = middle + 1;
      else upper = middle;
    }
    return samples[lower - 1];
  };
  const result: ReplayCursorSample[] = [];
  const firstAt = <Sample extends { readonly tMs: number }>(samples: readonly Sample[], time: number) => {
    let lower = 0;
    let upper = samples.length;
    while (lower < upper) {
      const middle = Math.floor((lower + upper) / 2);
      if (samples[middle].tMs < time) lower = middle + 1;
      else upper = middle;
    }
    return samples[lower]?.tMs === time ? samples[lower] : undefined;
  };
  const append = (sample: ReplayCursorSample) => {
    const previous = result.at(-1);
    if (previous?.insideFrame && sample.insideFrame && sample.tMs > previous.tMs) {
      // A cut must not turn a held gap into a short, interpolated movement.
      const middle = interpolateCursor(track, startMs + (previous.tMs + sample.tMs) / 2);
      const linear =
        middle !== null &&
        Math.abs(middle.x - (previous.x + sample.x) / 2) < 1e-7 &&
        Math.abs(middle.y - (previous.y + sample.y) / 2) < 1e-7;
      result.push(linear ? sample : { ...sample, breakBefore: true });
    } else result.push(sample);
  };
  for (const time of [...times].sort((left, right) => left - right)) {
    if (!isReplayTrackAvailable(data.capture, 'cursorSamples', time)) continue;
    const recorded = lastAt(track.samples, time);
    const click = lastAt(track.clicks, time);
    const anchor = click && (!recorded || click.tMs >= recorded.tMs) ? click : recorded;
    if (!anchor) continue;
    const projected = interpolateCursor(track, time);
    const sample: ReplayCursorSample = {
      tMs: time - startMs,
      x: projected?.x ?? anchor.x,
      y: projected?.y ?? anchor.y,
      insideFrame: projected !== null,
      ...(time === startMs || time === endMs || click?.tMs === time || recorded?.pinned
        ? { pinned: true as const }
        : {}),
      ...(anchor.viewportState === undefined ? {} : { viewportState: anchor.viewportState }),
      // The same anchor `interpolateCursor` takes its device from. Without it a clip loses the
      // finger: playback would hover under it and find no press for a hold mark.
      ...(anchor.touch ? { touch: true as const } : {}),
    };
    // Interpolation approaches the first equal-time anchor, then switches to the
    // last one. Keep both sides of that transition, including at the cut's end.
    const incoming = firstAt(track.clicks, time) ?? firstAt(track.samples, time);
    if (
      time > startMs &&
      incoming &&
      (incoming.x !== sample.x || incoming.y !== sample.y || incoming.insideFrame !== sample.insideFrame)
    ) {
      append({ ...incoming, tMs: time - startMs, pinned: true });
      append({ ...sample, pinned: true });
    } else append(sample);
  }
  return result;
}
