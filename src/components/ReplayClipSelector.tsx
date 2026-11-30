import type React from 'react';
import { useEffect, useRef, useState } from 'react';
import { frameIndexNearestMs, frameStartMs, type ReplayTimelineFrame } from '../core/replayTimeline';
import type { ReplayClipRange } from '../replay/replayClip';
import './ReplayClipSelector.css';
import { OsrsButton } from './ui/OsrsButton';

/** 30s at 600ms ticks: 50 intervals, so 51 included snapshots. A name, not a config. */
const LAST_PRESET_TICKS = 50;
/** Half-window for "Around current": the same ~30s (50 intervals), centered on the paused tick. */
const AROUND_CURRENT_HALF_TICKS = 25;

export interface ReplayClipSelectorProps {
  readonly totalFrames: number;
  /**
   * The replay's frames, for when each tick started: a tick that ran late is a longer one. Times
   * fall back to the 600 ms grid when omitted.
   */
  readonly frameTimeline?: readonly ReplayTimelineFrame[];
  /** Inclusive, tick-aligned. The component emits normalized ranges and clamps what it renders. */
  readonly range: ReplayClipRange;
  readonly onChange: (range: ReplayClipRange) => void;
  readonly onPreviewFrame?: (frame: number) => void;
  readonly onSeekFrame?: (frame: number) => void;
  /** Paused playhead of the underlying replay: marked on the track and centered by "Around current". */
  readonly currentFrame?: number;
  /**
   * Actual full-replay duration in ms (getReplayDurationMs: includes the ancillary tail, or the
   * cap for an imported clip). Shown when the selection is the full range, whose true length is
   * not just its frame span. Falls back to the frame span when omitted.
   */
  readonly fullDurationMs?: number;
  readonly disabled?: boolean;
  readonly sourceStartsMidFight?: boolean;
}

function clampFrame(frame: number, lastFrame: number): number {
  return Math.min(Math.max(0, Math.round(frame)), lastFrame);
}

/** The domain counts intervals between snapshots, so a one-frame clip is a zero-length snapshot. */
function rangeDurationMs(frames: readonly ReplayTimelineFrame[], startFrame: number, endFrame: number): number {
  return Math.max(0, frameStartMs(frames, endFrame) - frameStartMs(frames, startFrame));
}

const GRID_TIMELINE: readonly ReplayTimelineFrame[] = [];

/** m:ss.s, the one time voice shared by the duration readout and the editable start/end fields. */
export function formatReplayTime(ms: number): string {
  const tenths = Math.max(0, Math.round(ms / 100));
  const minutes = Math.floor(tenths / 600);
  const remainder = tenths - minutes * 600;
  const seconds = Math.floor(remainder / 10);
  return `${minutes}:${String(seconds).padStart(2, '0')}.${remainder % 10}`;
}

/**
 * Reads "m:ss", "m:ss.s", "ss" or "ss.s" into a raw frame index, or null when the text is not a
 * readable time. A comma is read as the decimal point too ("12,5"), as comma locales type it. Clamping to the track and to the opposite edge is the caller's job, so a partial
 * keystroke never fights the other handle.
 */
export function parseReplayTimeToFrame(
  text: string,
  frames: readonly ReplayTimelineFrame[] = GRID_TIMELINE,
): number | null {
  const trimmed = text.trim();
  if (trimmed === '') return null;
  const parts = trimmed.split(':');
  if (parts.length > 2) return null;
  const [minutesText, secondsText] = (parts.length === 2 ? parts : ['0', parts[0] ?? '']).map((part) =>
    part.replace(',', '.'),
  );
  if ((minutesText ?? '').trim() === '' || (secondsText ?? '').trim() === '') return null;
  const minutes = Number(minutesText);
  const seconds = Number(secondsText);
  if (!Number.isFinite(minutes) || !Number.isFinite(seconds) || minutes < 0 || seconds < 0) return null;
  return frameIndexNearestMs(frames, (minutes * 60 + seconds) * 1000);
}

/**
 * One editable time edge. Holds a local draft so a partial entry ("1:") is never committed nor
 * yanked out from under the typist; the frame is parsed and clamped on blur or Enter.
 */
function ClipTimeField({
  label,
  frame,
  frames,
  displayMs = frameStartMs(frames, frame),
  disabled,
  onCommitFrame,
  discardingDraft,
}: {
  readonly label: string;
  readonly frame: number;
  readonly frames: readonly ReplayTimelineFrame[];
  /** The time shown, when it differs from the frame's own (the full range's tail). */
  readonly displayMs?: number;
  readonly disabled: boolean;
  readonly onCommitFrame: (frame: number) => void;
  /** Set while a handle drag takes the field's focus: its draft is then dropped, not committed. */
  readonly discardingDraft: React.RefObject<boolean>;
}) {
  const [draft, setDraft] = useState<string | null>(null);
  const escapingRef = useRef(false);
  const commit = () => {
    if (draft === null) return;
    setDraft(null);
    if (escapingRef.current || discardingDraft.current) return;
    const parsed = parseReplayTimeToFrame(draft, frames);
    if (parsed !== null) onCommitFrame(parsed);
  };
  return (
    <label className="clip-time">
      <span className="clip-time__label">{label}</span>
      <input
        className="clip-time__input"
        type="text"
        autoComplete="off"
        value={draft ?? formatReplayTime(displayMs)}
        disabled={disabled}
        onChange={(event) => setDraft(event.target.value)}
        onBlur={commit}
        onKeyDown={(event) => {
          if (event.key === 'Enter') {
            event.preventDefault();
            event.currentTarget.blur();
          } else if (event.key === 'Escape') {
            // As the tick field does: drop the draft and leave the field, without closing the editor.
            event.preventDefault();
            event.stopPropagation();
            escapingRef.current = true;
            try {
              event.currentTarget.blur();
            } finally {
              escapingRef.current = false;
            }
          }
        }}
      />
    </label>
  );
}

/**
 * Controlled editor for a replay's clip range.
 *
 * Two `role="slider"` handles over one track (not stacked native inputs) plus editable start/end
 * time fields: the band, the paused-tick marker, the duration readout and the fields all read from
 * the same range, and every emitted range is normalized (integer, ordered, in bounds). The handles
 * are dragged only; the time fields are the typed route, and as text fields they keep their keys
 * from the replay transport.
 */
export function ReplayClipSelector({
  totalFrames,
  frameTimeline = GRID_TIMELINE,
  range,
  onChange,
  onPreviewFrame,
  onSeekFrame,
  currentFrame,
  fullDurationMs,
  disabled = false,
  sourceStartsMidFight = false,
}: ReplayClipSelectorProps) {
  const trackRef = useRef<HTMLDivElement>(null);
  const timesRef = useRef<HTMLDivElement>(null);
  const discardingDraftRef = useRef(false);
  const dragCleanupRef = useRef<(() => void) | null>(null);
  const [dragRange, setDragRange] = useState<ReplayClipRange | null>(null);

  // A drag's window listeners outlive the component when the editor closes mid-drag
  // (Escape); unmounting detaches them so no stale onChange can fire afterwards.
  useEffect(
    () => () => {
      dragCleanupRef.current?.();
    },
    [],
  );

  const lastFrame = Math.max(0, totalFrames - 1);
  const selected = dragRange ?? range;
  const startFrame = clampFrame(selected.startFrame, lastFrame);
  const endFrame = clampFrame(selected.endFrame, lastFrame);
  const framePercent = (frame: number): number => (lastFrame === 0 ? 0 : (frame / lastFrame) * 100);
  const isFullRange = startFrame === 0 && endFrame === lastFrame;
  const durationMs =
    isFullRange && fullDurationMs !== undefined ? fullDurationMs : rangeDurationMs(frameTimeline, startFrame, endFrame);
  // The full replay plays on past its last tick (cursor, clicks, modifiers), so its end is that
  // tail, not the last frame: End and the length readout then agree.
  const endMs = isFullRange && fullDurationMs !== undefined ? fullDurationMs : frameStartMs(frameTimeline, endFrame);

  const frameFromClientX = (clientX: number): number | null => {
    const rect = trackRef.current?.getBoundingClientRect();
    // A zero-width track (hidden or pre-layout) has no tick under the pointer.
    if (!rect || rect.width <= 0) return null;
    const ratio = Math.min(1, Math.max(0, (clientX - rect.left) / rect.width));
    return Math.round(ratio * lastFrame);
  };

  const handlePointerDown = (handle: 'start' | 'end') => (event: React.PointerEvent<HTMLDivElement>) => {
    if (disabled || event.button !== 0) return;
    dragCleanupRef.current?.();
    // No compatibility focus or text selection: the handles are pointer-only (keyboard and focus policy).
    event.preventDefault();
    // That also keeps a time field focused, and its draft would commit on a later blur, over this
    // drag: drop the draft and leave the field now.
    const active = document.activeElement;
    if (active instanceof HTMLElement && timesRef.current?.contains(active)) {
      discardingDraftRef.current = true;
      try {
        active.blur();
      } finally {
        discardingDraftRef.current = false;
      }
    }
    // The opposite edge is fixed for the whole drag, so the window listeners never
    // read a stale `range` captured before a mid-drag re-render.
    const oppositeFrame = handle === 'start' ? endFrame : startFrame;
    let latest: ReplayClipRange | null = null;
    let previewFrame: number | null = null;
    let previewRaf: number | null = null;
    const onMove = (moveEvent: PointerEvent) => {
      const frame = frameFromClientX(moveEvent.clientX);
      if (frame === null) return;
      latest =
        handle === 'start'
          ? { startFrame: Math.min(frame, oppositeFrame), endFrame: oppositeFrame }
          : { startFrame: oppositeFrame, endFrame: Math.max(frame, oppositeFrame) };
      setDragRange(latest);
      previewFrame = handle === 'start' ? latest.startFrame : latest.endFrame;
      if (previewRaf === null)
        previewRaf = requestAnimationFrame(() => {
          previewRaf = null;
          if (previewFrame !== null) onPreviewFrame?.(previewFrame);
        });
    };
    const dispose = () => {
      window.removeEventListener('pointermove', onMove);
      window.removeEventListener('pointerup', finish);
      window.removeEventListener('pointercancel', finish);
      window.removeEventListener('blur', finish);
      if (previewRaf !== null) cancelAnimationFrame(previewRaf);
      dragCleanupRef.current = null;
    };
    const finish = () => {
      dispose();
      setDragRange(null);
      if (latest && previewFrame !== null) {
        onChange(latest);
        onSeekFrame?.(previewFrame);
      }
    };
    dragCleanupRef.current = dispose;
    window.addEventListener('pointermove', onMove);
    window.addEventListener('pointerup', finish);
    window.addEventListener('pointercancel', finish);
    window.addEventListener('blur', finish);
  };

  // The time fields commit a raw frame; the selector owns the clamp to the track and to the
  // opposite edge, exactly as the drag path does.
  const commitFrame = (handle: 'start' | 'end', frame: number) => {
    const clamped = clampFrame(frame, lastFrame);
    onChange(
      handle === 'start'
        ? { startFrame: Math.min(clamped, endFrame), endFrame }
        : { startFrame, endFrame: Math.max(clamped, startFrame) },
    );
    onSeekFrame?.(handle === 'start' ? Math.min(clamped, endFrame) : Math.max(clamped, startFrame));
  };

  const fullRange: ReplayClipRange = { startFrame: 0, endFrame: lastFrame };
  const lastThirtyRange: ReplayClipRange = {
    startFrame: Math.max(0, lastFrame - LAST_PRESET_TICKS),
    endFrame: lastFrame,
  };
  const aroundCurrentRange: ReplayClipRange | null =
    currentFrame === undefined
      ? null
      : {
          startFrame: clampFrame(currentFrame - AROUND_CURRENT_HALF_TICKS, lastFrame),
          endFrame: clampFrame(currentFrame + AROUND_CURRENT_HALF_TICKS, lastFrame),
        };
  const isCurrentRange = (candidate: ReplayClipRange): boolean =>
    candidate.startFrame === startFrame && candidate.endFrame === endFrame;
  // At most one preset reads as the current one (disabled). In a replay under 30 seconds all
  // three are the same range; the whole replay says the most about it (it keeps the original
  // start), then the fixed trailing window, then the window around the playhead.
  const currentPreset: 'full' | 'last' | 'around' | null = isCurrentRange(fullRange)
    ? 'full'
    : isCurrentRange(lastThirtyRange)
      ? 'last'
      : aroundCurrentRange !== null && isCurrentRange(aroundCurrentRange)
        ? 'around'
        : null;
  const startsMidFight = sourceStartsMidFight || startFrame > 0;

  return (
    <fieldset
      className={`replay-clip-selector${disabled ? ' replay-clip-selector--disabled' : ''}`}
      aria-label="Clip selection"
    >
      <div className="clip-times" ref={timesRef}>
        <ClipTimeField
          label="Start"
          frame={startFrame}
          frames={frameTimeline}
          disabled={disabled}
          onCommitFrame={(frame) => commitFrame('start', frame)}
          discardingDraft={discardingDraftRef}
        />
        <ClipTimeField
          label="End"
          frame={endFrame}
          frames={frameTimeline}
          displayMs={endMs}
          disabled={disabled}
          onCommitFrame={(frame) => commitFrame('end', frame)}
          discardingDraft={discardingDraftRef}
        />
        <p className="clip-duration" title="Clip duration">
          {formatReplayTime(durationMs)}
        </p>
      </div>

      <div className="clip-track" ref={trackRef}>
        <div className="clip-track__rail" aria-hidden="true">
          <div
            className="clip-track__band"
            style={{
              left: `${framePercent(startFrame)}%`,
              width: `${framePercent(endFrame) - framePercent(startFrame)}%`,
            }}
          />
        </div>
        {currentFrame !== undefined && (
          <div
            className="clip-track__playhead"
            aria-hidden="true"
            style={{ left: `${framePercent(clampFrame(currentFrame, lastFrame))}%` }}
          />
        )}
        {/* biome-ignore lint/a11y/useFocusableInteractive: dragged only; the Start and End time fields are the typed route (Keyboard and focus policy). */}
        <div
          role="slider"
          className="clip-handle clip-handle--start"
          style={{ left: `${framePercent(startFrame)}%` }}
          aria-label="Clip start"
          aria-orientation="horizontal"
          aria-valuemin={0}
          aria-valuemax={endFrame}
          aria-valuenow={startFrame}
          aria-valuetext={formatReplayTime(frameStartMs(frameTimeline, startFrame))}
          aria-disabled={disabled}
          onPointerDown={handlePointerDown('start')}
        />
        {/* biome-ignore lint/a11y/useFocusableInteractive: dragged only; the Start and End time fields are the typed route (Keyboard and focus policy). */}
        <div
          role="slider"
          className="clip-handle clip-handle--end"
          style={{ left: `${framePercent(endFrame)}%` }}
          aria-label="Clip end"
          aria-orientation="horizontal"
          aria-valuemin={startFrame}
          aria-valuemax={lastFrame}
          aria-valuenow={endFrame}
          aria-valuetext={formatReplayTime(endMs)}
          aria-disabled={disabled}
          onPointerDown={handlePointerDown('end')}
        />
      </div>

      <div className="clip-actions">
        <OsrsButton
          variant="small"
          disabled={disabled || currentPreset === 'last'}
          onClick={() => {
            onChange(lastThirtyRange);
            onSeekFrame?.(lastThirtyRange.startFrame);
          }}
        >
          Last 30s
        </OsrsButton>
        {aroundCurrentRange !== null && (
          <OsrsButton
            variant="small"
            disabled={disabled || currentPreset === 'around'}
            onClick={() => {
              onChange(aroundCurrentRange);
              onSeekFrame?.(aroundCurrentRange.startFrame);
            }}
          >
            Around current
          </OsrsButton>
        )}
        <OsrsButton
          variant="small"
          disabled={disabled || currentPreset === 'full'}
          onClick={() => {
            onChange(fullRange);
            onSeekFrame?.(fullRange.startFrame);
          }}
        >
          Full length
        </OsrsButton>
        <span
          className={`clip-takeover-note${startsMidFight ? ' clip-takeover-note--unavailable' : ''}`}
          style={{ visibility: startsMidFight ? 'visible' : 'hidden' }}
        >
          Take over and Practice require the original start.
        </span>
      </div>
    </fieldset>
  );
}
