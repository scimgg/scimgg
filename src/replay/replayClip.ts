import { projectActiveClicks } from '../components/replayCursorProjection';
import type { ReplayRecorderData } from '../core/ReplayRecorder';
import { isReplayTrackAvailable } from '../core/replayCaptureCoverage';
import { buildReplayMenuTimeline, type ReplayMenuEvent, replayMenuStateAt } from '../core/replayMenu';
import { presentationStateAt } from '../core/replayPresentation';
import { frameStartMs } from '../core/replayTimeline';
import { interpolateReplayViewportState } from '../render/projections/replayViewportMapper';
import type { ReplayCapture, TrackCapture } from './format/capture';
import { createReplayEffectContext } from './replayClipContext';
import { clipReplayCursorSamples } from './replayClipCursor';

/**
 * Inclusive indices into the supplied data, not engine tick numbers. A partial
 * clip spans [frameStartMs(startFrame), frameStartMs(endFrame)], including both boundary samples.
 * A one-frame clip is a zero-duration snapshot. Full range preserves the original tail.
 */
export interface ReplayClipRange {
  readonly startFrame: number;
  readonly endFrame: number;
}

export class ReplayClipRangeError extends Error {
  readonly name = 'ReplayClipRangeError';
  constructor(
    readonly range: ReplayClipRange,
    readonly frameCount: number,
  ) {
    super('Invalid inclusive replay clip range');
  }
}

/** Shares retained snapshots without mutating them; ReplayRecorder.load owns the mutable playback copy. */
export function clipReplayData(data: ReplayRecorderData, range: ReplayClipRange): ReplayRecorderData {
  const { startFrame, endFrame } = range;
  if (
    !Number.isSafeInteger(startFrame) ||
    !Number.isSafeInteger(endFrame) ||
    startFrame < 0 ||
    endFrame < startFrame ||
    endFrame >= data.frames.length
  ) {
    throw new ReplayClipRangeError(range, data.frames.length);
  }
  if (startFrame === 0 && endFrame === data.frames.length - 1) return data;

  const startMs = frameStartMs(data.frames, startFrame);
  const endMs = frameStartMs(data.frames, endFrame);
  // A timed recording keeps its real tick starts, rebased like every other track.
  const timed = data.frames.some((frame) => frame.startMs !== undefined);
  const coverage = data.capture;
  const available = (track: keyof ReplayCapture) => isReplayTrackAvailable(coverage, track, startMs);
  const window = { startMs, endMs };
  const rebase = <Sample extends { readonly tMs: number }>(
    samples: readonly Sample[],
    track: keyof ReplayCapture,
  ): Sample[] =>
    samples
      .filter(
        (sample) => sample.tMs > startMs && sample.tMs <= endMs && isReplayTrackAvailable(coverage, track, sample.tMs),
      )
      .map((sample) => ({ ...sample, tMs: sample.tMs - startMs }));
  const baseline = <Sample extends { readonly tMs: number }>(samples: readonly Sample[]): Sample | undefined => {
    for (let index = samples.length - 1; index >= 0; index--) {
      const sample = samples[index];
      if (sample && sample.tMs <= startMs) return sample;
    }
    return undefined;
  };

  const presentation = available('presentationSamples') ? presentationStateAt(data.presentationSamples, startMs) : null;
  const modifier = available('modifierSamples') ? baseline(data.modifierSamples) : undefined;
  const viewport = available('viewportSamples')
    ? interpolateReplayViewportState(data.viewportSamples, startMs, data.frames[startFrame]?.viewportState)
    : undefined;
  const menuEvents: ReplayMenuEvent[] = [];
  if (data.menuEvents && available('menuEvents')) {
    const preceding = data.menuEvents.filter((event) => event.tMs <= startMs);
    const menu = replayMenuStateAt(buildReplayMenuTimeline(preceding), startMs);
    if (preceding.length > 0)
      menuEvents.push(menu === null ? { kind: 'close', tMs: 0 } : { kind: 'open', tMs: 0, state: menu });
    menuEvents.push(...rebase(data.menuEvents, 'menuEvents'));
  }

  const clipCapture = (status: TrackCapture): TrackCapture => {
    if (status.stoppedAtMs === null) return status;
    if (status.stoppedAtMs > endMs) return { provenance: status.provenance, stoppedAtMs: null, reason: null };
    return { ...status, stoppedAtMs: Math.max(0, status.stoppedAtMs - startMs) };
  };
  const capture: ReplayCapture = {
    cursorSamples: clipCapture(coverage.cursorSamples),
    cursorClicks: clipCapture(coverage.cursorClicks),
    presentationSamples: clipCapture(coverage.presentationSamples),
    viewportSamples: clipCapture(coverage.viewportSamples),
    modifierSamples: clipCapture(coverage.modifierSamples),
    menuEvents: clipCapture(coverage.menuEvents),
    overlays: clipCapture(coverage.overlays),
  };
  const precedingDamageLength = startFrame === 0 ? 0 : (data.frames[startFrame - 1]?.damageHistoryLength ?? 0);
  const endDamageLength = data.frames[endFrame]?.damageHistoryLength ?? 0;
  const { overlays, ...source } = data;
  const effectContext = startFrame > 0 ? createReplayEffectContext(data.frames, startFrame) : undefined;
  const openingClicks = available('cursorClicks')
    ? projectActiveClicks(
        { samples: data.cursorSamples, clicks: data.cursorClicks, openingClicks: data.clip?.openingClicks },
        startMs,
      )
        .filter((click) => click.elapsedMs > 0)
        .map(({ type, x, y, elapsedMs }) => ({ type, x, y, elapsedMs }))
    : [];
  return {
    ...source,
    frames: data.frames.slice(startFrame, endFrame + 1).map((frame, index) => ({
      ...frame,
      ...(timed ? { startMs: frameStartMs(data.frames, startFrame + index) - startMs } : {}),
      damageHistoryLength: frame.damageHistoryLength - precedingDamageLength,
      ...(index === 0 && effectContext ? { effectContext } : {}),
    })),
    damageHistory: data.damageHistory.slice(precedingDamageLength, endDamageLength),
    cursorSamples: clipReplayCursorSamples(data, window),
    cursorClicks: data.cursorClicks
      .filter(
        (click) =>
          click.tMs >= startMs && click.tMs <= endMs && isReplayTrackAvailable(coverage, 'cursorClicks', click.tMs),
      )
      .map((click) => ({ ...click, tMs: click.tMs - startMs })),
    presentationSamples: [
      ...(presentation ? [{ tMs: 0, state: presentation }] : []),
      ...rebase(data.presentationSamples, 'presentationSamples'),
    ],
    viewportSamples: [
      ...(viewport ? [{ tMs: 0, viewportState: viewport }] : []),
      ...rebase(data.viewportSamples, 'viewportSamples'),
    ],
    modifierSamples: [
      ...(modifier ? [{ ...modifier, tMs: 0 }] : []),
      ...rebase(data.modifierSamples, 'modifierSamples'),
    ],
    ...(data.menuEvents === undefined ? {} : { menuEvents }),
    ...(overlays === undefined || !available('overlays') ? {} : { overlays }),
    capture,
    clip: {
      sourceStartFrame: (data.clip?.sourceStartFrame ?? 0) + startFrame,
      durationMs: endMs - startMs,
      ...(openingClicks.length > 0 ? { openingClicks } : {}),
    },
  };
}
