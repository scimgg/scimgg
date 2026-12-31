import { useRef } from 'react';
import { HoverHintButton } from '../../components/ui/HoverHintControl';
import type { StudyView, TransportView } from '../sessionView';
import { PlayerGlyph, StripGlyphIcon } from './stripGlyphs';
import { studyAxis, transportReadout } from './stripModel';

export interface TransportControls {
  readonly pause: () => void;
  readonly play: () => void;
  readonly step: (delta: -1 | 1) => void;
  readonly seek: (position: number) => void;
}

/**
 * The scrubber: a pointer-only track (no focus, no arrow keys; DESIGN.md, Keyboard and focus
 * policy). Watch can seek the entire example, including frames not materialized yet.
 */
type Axis = ReturnType<typeof studyAxis>;

function Scrubber({
  transport,
  onSeek,
  axis: { span, firstFrame, origin },
  study,
}: {
  readonly transport: TransportView;
  readonly onSeek: (n: number) => void;
  readonly axis: Axis;
  readonly study?: StudyView | null;
}) {
  const trackRef = useRef<HTMLDivElement>(null);
  const lastSought = useRef<number | null>(null);
  const last = transport.length - 1;
  const cursor = `${((firstFrame + transport.position) / span) * 100}%`;

  const seekAt = (clientX: number) => {
    const track = trackRef.current;
    if (track === null || last < 0) return;
    const box = track.getBoundingClientRect();
    const ratio = box.width > 0 ? (clientX - box.left) / box.width : 0;
    const position = Math.min(Math.max(Math.round(ratio * span) - firstFrame, 0), last);
    if (position === lastSought.current) return;
    lastSought.current = position;
    onSeek(position);
  };

  return (
    // biome-ignore lint/a11y/useFocusableInteractive: pointer-only by policy (docs/agent-reference.md, Keyboard and focus policy).
    <div
      ref={trackRef}
      className="ts-scrub"
      role="slider"
      aria-label="Playback position"
      aria-valuemin={1}
      aria-valuemax={Math.max(transport.length, 1)}
      aria-valuenow={transport.position + 1}
      aria-valuetext={transportReadout(transport.position, transport.length)}
      onPointerDown={(event) => {
        if (event.button !== 0) return;
        event.preventDefault();
        lastSought.current = null;
        event.currentTarget.setPointerCapture?.(event.pointerId);
        seekAt(event.clientX);
      }}
      onPointerMove={(event) => {
        if (event.currentTarget.hasPointerCapture?.(event.pointerId)) seekAt(event.clientX);
      }}
      onPointerUp={(event) => event.currentTarget.releasePointerCapture?.(event.pointerId)}
    >
      <span className="ts-scrub__rail" aria-hidden="true">
        <span className="ts-scrub__elapsed" style={{ width: cursor }} />
        {study?.marks.map(
          (mark) =>
            mark.frame !== null && (
              <span
                className="ts-scrub__notch"
                key={`${mark.offset}:${mark.opponent}`}
                style={{ left: `${((origin + mark.offset) / span) * 100}%` }}
              />
            ),
        )}
        <span className="ts-scrub__thumb" style={{ left: cursor }} />
      </span>
    </div>
  );
}

/** The sequence answers "what comes next?". Exact timing stays on the seek rail, so even
 * consecutive ticks and simultaneous actions have separate, readable tap targets. */
export function StudySteps({
  study,
  selected,
  onMark,
}: {
  study: StudyView;
  selected: number | null;
  onMark: (index: number, frame: number) => void;
}) {
  return (
    <div className="ts-sequence">
      {study.marks.map((mark, index) => (
        <div
          className="ts-mark"
          key={`${mark.offset}:${mark.opponent}`}
          data-opponent={mark.opponent || undefined}
          data-repeat={mark.repeat || undefined}
          data-emphasis={mark.emphasis || undefined}
          data-current={(index === selected && mark.frame !== null) || undefined}
        >
          <button
            type="button"
            tabIndex={-1}
            aria-label={mark.label}
            aria-current={(index === selected && mark.frame !== null) || undefined}
            disabled={mark.frame === null}
            onClick={() => mark.frame !== null && onMark(index, mark.frame)}
          >
            {mark.repeat ? 'Repeat' : mark.tag || mark.label}
          </button>
        </div>
      ))}
    </div>
  );
}

/** Watch has one playback action in the mode row. Review keeps its inline play button. */
export function Transport({
  transport,
  controls,
  watch,
}: {
  readonly transport: TransportView;
  readonly controls: TransportControls;
  readonly watch?: { study: StudyView | null; inspect: (index: null) => void };
}) {
  const atStart = transport.position <= 0;
  const atEnd = transport.ended && transport.position >= transport.length - 1;
  const axis = studyAxis(watch?.study ?? null, transport);
  const step = (delta: -1 | 1) => {
    watch?.inspect(null);
    controls.step(delta);
  };
  return (
    <div className="ts-transport">
      {!watch && (
        <HoverHintButton
          type="button"
          tabIndex={-1}
          className="ts-icon-btn"
          aria-label={transport.playing ? 'Pause' : 'Play'}
          onClick={transport.playing ? controls.pause : controls.play}
        >
          <StripGlyphIcon glyph={transport.playing ? 'pause' : 'play'} />
        </HoverHintButton>
      )}
      <HoverHintButton
        type="button"
        className="ts-icon-btn"
        aria-label="Back one tick"
        tabIndex={-1}
        disabled={atStart}
        onClick={() => step(-1)}
      >
        <PlayerGlyph glyph="stepBack" disabled={atStart} />
      </HoverHintButton>
      <div className="ts-timeline">
        <Scrubber
          transport={transport}
          axis={axis}
          study={watch?.study}
          onSeek={(frame) => {
            watch?.inspect(null);
            controls.seek(frame);
          }}
        />
      </div>
      <HoverHintButton
        type="button"
        className="ts-icon-btn"
        aria-label="Forward one tick"
        tabIndex={-1}
        disabled={atEnd}
        onClick={() => step(1)}
      >
        <PlayerGlyph glyph="stepForward" disabled={atEnd} />
      </HoverHintButton>
    </div>
  );
}
