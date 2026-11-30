// @vitest-environment happy-dom

import { fireEvent, render, screen } from '@testing-library/react';
import type { ComponentProps } from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { formatReplayTime, parseReplayTimeToFrame, ReplayClipSelector } from '../ReplayClipSelector';

afterEach(() => vi.restoreAllMocks());

function makeProps(
  overrides: Partial<ComponentProps<typeof ReplayClipSelector>> = {},
): ComponentProps<typeof ReplayClipSelector> {
  return {
    totalFrames: 100,
    range: { startFrame: 10, endFrame: 20 },
    onChange: vi.fn(),
    ...overrides,
  };
}

/** 100px track over 101 frames: one pixel per tick, so clientX reads as the frame. */
function mockTrackRect(container: HTMLElement): void {
  const track = container.querySelector('.clip-track') as HTMLElement;
  vi.spyOn(track, 'getBoundingClientRect').mockReturnValue({
    left: 0,
    top: 0,
    width: 100,
    height: 20,
    right: 100,
    bottom: 20,
    x: 0,
    y: 0,
    toJSON: () => ({}),
  } as DOMRect);
}

describe('replay clip times', () => {
  it('formats elapsed time and parses editable times into tick boundaries', () => {
    expect(formatReplayTime(30000)).toBe('0:30.0');
    expect(formatReplayTime(0)).toBe('0:00.0');
    expect(parseReplayTimeToFrame('0:30')).toBe(50);
    expect(parseReplayTimeToFrame('12.3')).toBe(21);
    expect(parseReplayTimeToFrame('1:')).toBeNull();
    expect(parseReplayTimeToFrame('-5')).toBeNull();
  });

  it('reads a comma as the decimal point, as comma locales type it', () => {
    expect(parseReplayTimeToFrame('12,5')).not.toBeNull();
    expect(parseReplayTimeToFrame('12,5')).toBe(parseReplayTimeToFrame('12.5'));
    expect(parseReplayTimeToFrame('1:02,4')).toBe(parseReplayTimeToFrame('1:02.4'));
    expect(parseReplayTimeToFrame('1,2,3')).toBeNull();
  });

  it('shows and reads times through the real tick starts of a recording with a late tick', () => {
    const frameTimeline = [{ startMs: 0 }, { startMs: 1000 }, { startMs: 1600 }, { startMs: 2200 }];
    expect(parseReplayTimeToFrame('1.1', frameTimeline)).toBe(1);
    expect(parseReplayTimeToFrame('1.4', frameTimeline)).toBe(2);

    render(
      <ReplayClipSelector {...makeProps({ totalFrames: 4, frameTimeline, range: { startFrame: 1, endFrame: 2 } })} />,
    );

    expect(screen.getByLabelText('Start')).toHaveValue('0:01.0');
    expect(screen.getByLabelText('End')).toHaveValue('0:01.6');
    expect(screen.getByTitle('Clip duration')).toHaveTextContent('0:00.6');
  });
});

describe('ReplayClipSelector', () => {
  it('keeps the original-start guidance mounted when the clip boundary changes', () => {
    const { rerender } = render(<ReplayClipSelector {...makeProps({ range: { startFrame: 0, endFrame: 20 } })} />);
    const note = screen.getByText('Take over and Practice require the original start.');
    expect(note).not.toHaveClass('clip-takeover-note--unavailable');
    expect(note).not.toBeVisible();
    rerender(<ReplayClipSelector {...makeProps({ range: { startFrame: 5, endFrame: 20 } })} />);
    expect(screen.getByText('Take over and Practice require the original start.')).toBe(note);
    expect(note).toHaveClass('clip-takeover-note--unavailable');
    expect(note).toBeVisible();
  });

  it('retains the restriction when an imported clip already starts mid-fight', () => {
    render(
      <ReplayClipSelector {...makeProps({ range: { startFrame: 0, endFrame: 20 }, sourceStartsMidFight: true })} />,
    );
    expect(screen.getByText('Take over and Practice require the original start.')).toHaveClass(
      'clip-takeover-note--unavailable',
    );
    expect(screen.getByText('Take over and Practice require the original start.')).toBeVisible();
  });

  it('commits typed times on blur without changing the selection during a partial entry', () => {
    const onChange = vi.fn();
    render(<ReplayClipSelector {...makeProps({ onChange })} />);
    const start = screen.getByRole('textbox', { name: 'Start' });
    fireEvent.change(start, { target: { value: '0:' } });
    expect(onChange).not.toHaveBeenCalled();
    fireEvent.change(start, { target: { value: '0:09' } });
    fireEvent.blur(start);
    expect(onChange).toHaveBeenCalledWith({ startFrame: 15, endFrame: 20 });
  });

  it('asks touch devices for their full keyboard, since the decimal pad has no colon', () => {
    render(<ReplayClipSelector {...makeProps()} />);
    for (const name of ['Start', 'End']) {
      const field = screen.getByRole('textbox', { name });
      expect(field).toHaveAttribute('type', 'text');
      expect(field).not.toHaveAttribute('inputmode');
    }
  });

  it('drops a typed time on Escape and leaves the field, keeping Escape from the editor behind it', () => {
    const onChange = vi.fn();
    const outerKeyDown = vi.fn();
    render(
      // biome-ignore lint/a11y/noStaticElementInteractions: a test listener standing in for the replay bar's Escape.
      <div onKeyDown={outerKeyDown}>
        <ReplayClipSelector {...makeProps({ onChange })} />
      </div>,
    );
    const start = screen.getByRole('textbox', { name: 'Start' });
    start.focus();
    fireEvent.change(start, { target: { value: '0:09' } });

    fireEvent.keyDown(start, { key: 'Escape' });

    expect(onChange).not.toHaveBeenCalled();
    expect(outerKeyDown).not.toHaveBeenCalled();
    expect(document.activeElement).not.toBe(start);
    expect(start).toHaveValue(formatReplayTime(10 * 600));
  });

  it('drops a typed time when a handle is grabbed, so the drag is not overwritten on a later blur', () => {
    const onChange = vi.fn();
    const { container } = render(
      <ReplayClipSelector {...makeProps({ totalFrames: 101, range: { startFrame: 0, endFrame: 60 }, onChange })} />,
    );
    mockTrackRect(container);
    const end = screen.getByRole('textbox', { name: 'End' });
    end.focus();
    fireEvent.change(end, { target: { value: '0:03' } });

    fireEvent.pointerDown(screen.getByRole('slider', { name: 'Clip end' }), { button: 0, clientX: 60 });
    expect(document.activeElement).not.toBe(end);
    fireEvent.pointerMove(window, { clientX: 30 });
    fireEvent.pointerUp(window);
    fireEvent.blur(end);

    expect(onChange).toHaveBeenCalledOnce();
    expect(onChange).toHaveBeenCalledWith({ startFrame: 0, endFrame: 30 });
    expect(end).toHaveValue(formatReplayTime(60 * 600));
  });

  it('exposes both edges as tick-aligned sliders bounded by each other', () => {
    render(<ReplayClipSelector {...makeProps()} />);

    const start = screen.getByRole('slider', { name: 'Clip start' });
    expect(start).toHaveAttribute('aria-valuemin', '0');
    expect(start).toHaveAttribute('aria-valuemax', '20');
    expect(start).toHaveAttribute('aria-valuenow', '10');
    expect(start).toHaveAttribute('aria-valuetext', '0:06.0');

    const end = screen.getByRole('slider', { name: 'Clip end' });
    expect(end).toHaveAttribute('aria-valuemin', '10');
    expect(end).toHaveAttribute('aria-valuemax', '99');
    expect(end).toHaveAttribute('aria-valuenow', '20');
    expect(end).toHaveAttribute('aria-valuetext', '0:12.0');
  });

  it('reads the inclusive duration beside the label', () => {
    render(<ReplayClipSelector {...makeProps({ range: { startFrame: 10, endFrame: 59 } })} />);

    expect(screen.getByText('0:29.4')).toBeDefined();
  });

  it('ends the full range at the replay’s own tail, so End agrees with the length', () => {
    render(<ReplayClipSelector {...makeProps({ range: { startFrame: 0, endFrame: 99 }, fullDurationMs: 60_000 })} />);

    expect(screen.getByText('1:00.0')).toBeDefined();
    expect(screen.getByLabelText('End')).toHaveValue('1:00.0');
    expect(screen.getByRole('slider', { name: 'Clip end' })).toHaveAttribute('aria-valuetext', '1:00.0');
  });

  it('ends a trimmed range at its last tick even when the replay runs on past it', () => {
    render(<ReplayClipSelector {...makeProps({ range: { startFrame: 0, endFrame: 50 }, fullDurationMs: 60_000 })} />);

    expect(screen.getByLabelText('End')).toHaveValue('0:30.0');
    expect(screen.getByText('0:30.0', { selector: '.clip-duration' })).toBeDefined();
  });

  // Keyboard and focus policy: the handles are dragged; the Start and End fields are typed.
  it('takes no focus or keys on its handles', () => {
    const onChange = vi.fn();
    render(<ReplayClipSelector {...makeProps({ onChange })} />);
    const start = screen.getByRole('slider', { name: 'Clip start' });

    expect(start).not.toHaveAttribute('tabindex');
    fireEvent.keyDown(start, { key: 'ArrowRight' });
    fireEvent.keyDown(start, { key: 'End' });
    expect(onChange).not.toHaveBeenCalled();
  });

  it('offers the trailing 30 seconds in one click', () => {
    const onChange = vi.fn();
    render(<ReplayClipSelector {...makeProps({ onChange })} />);

    fireEvent.click(screen.getByRole('button', { name: 'Last 30s' }));

    expect(onChange).toHaveBeenCalledWith({ startFrame: 49, endFrame: 99 });
  });

  it('centers Around current on the paused tick and clamps at both ends', () => {
    const onChange = vi.fn();
    const { rerender } = render(<ReplayClipSelector {...makeProps({ currentFrame: 30, onChange })} />);
    fireEvent.click(screen.getByRole('button', { name: 'Around current' }));
    expect(onChange).toHaveBeenLastCalledWith({ startFrame: 5, endFrame: 55 });

    rerender(<ReplayClipSelector {...makeProps({ currentFrame: 95, onChange })} />);
    fireEvent.click(screen.getByRole('button', { name: 'Around current' }));
    expect(onChange).toHaveBeenLastCalledWith({ startFrame: 70, endFrame: 99 });
  });

  it('omits Around current without a playhead and omits Preview without a handler', () => {
    render(<ReplayClipSelector {...makeProps()} />);

    expect(screen.queryByRole('button', { name: 'Around current' })).toBeNull();
    expect(screen.queryByRole('button', { name: 'Preview clip' })).toBeNull();
  });

  it('restores the full range, and disables the preset that is already selected', () => {
    const onChange = vi.fn();
    const { rerender } = render(<ReplayClipSelector {...makeProps({ onChange })} />);
    fireEvent.click(screen.getByRole('button', { name: 'Full length' }));
    expect(onChange).toHaveBeenLastCalledWith({ startFrame: 0, endFrame: 99 });

    rerender(<ReplayClipSelector {...makeProps({ range: { startFrame: 0, endFrame: 99 }, onChange })} />);
    expect(screen.getByRole('button', { name: 'Full length' })).toBeDisabled();
  });

  it('marks one preset as current even when a short replay makes them all the same range', () => {
    // 12 frames (7s): the last 30s, the window around the playhead and the whole replay coincide.
    const props = { totalFrames: 12, range: { startFrame: 0, endFrame: 11 }, currentFrame: 5 };
    const { rerender } = render(<ReplayClipSelector {...makeProps(props)} />);
    const current = () =>
      screen
        .getAllByRole('button')
        .filter((button) => ['Last 30s', 'Around current', 'Full length'].includes(button.textContent ?? ''))
        .filter((button) => (button as HTMLButtonElement).disabled)
        .map((button) => button.textContent);
    expect(current()).toEqual(['Full length']);

    // Trimmed, the trailing window is current ahead of the playhead's when the two coincide.
    rerender(
      <ReplayClipSelector
        {...makeProps({ totalFrames: 100, range: { startFrame: 49, endFrame: 99 }, currentFrame: 74 })}
      />,
    );
    expect(current()).toEqual(['Last 30s']);

    rerender(
      <ReplayClipSelector
        {...makeProps({ totalFrames: 100, range: { startFrame: 5, endFrame: 55 }, currentFrame: 30 })}
      />,
    );
    expect(current()).toEqual(['Around current']);
  });

  it('drags an edge to the tick under the pointer, blocked by the opposite edge', () => {
    const onChange = vi.fn();
    const { container } = render(
      <ReplayClipSelector {...makeProps({ totalFrames: 101, range: { startFrame: 0, endFrame: 60 }, onChange })} />,
    );
    mockTrackRect(container);
    const start = screen.getByRole('slider', { name: 'Clip start' });

    fireEvent.pointerDown(start, { button: 0, clientX: 0 });
    fireEvent.pointerMove(window, { clientX: 30 });
    expect(onChange).not.toHaveBeenCalled();
    expect(start).toHaveAttribute('aria-valuenow', '30');

    fireEvent.pointerMove(window, { clientX: 90 });
    expect(start).toHaveAttribute('aria-valuenow', '60');

    fireEvent.pointerUp(window);
    fireEvent.pointerMove(window, { clientX: 10 });
    expect(onChange).toHaveBeenCalledOnce();
    expect(onChange).toHaveBeenCalledWith({ startFrame: 60, endFrame: 60 });
  });

  // Escape closes the dialog mid-drag; the window listeners must not outlive it.
  it('detaches a drag when the selector unmounts mid-drag', () => {
    const onChange = vi.fn();
    const { container, unmount } = render(
      <ReplayClipSelector {...makeProps({ totalFrames: 101, range: { startFrame: 0, endFrame: 60 }, onChange })} />,
    );
    mockTrackRect(container);

    fireEvent.pointerDown(screen.getByRole('slider', { name: 'Clip start' }), { button: 0, clientX: 0 });
    unmount();
    fireEvent.pointerMove(window, { clientX: 30 });

    expect(onChange).not.toHaveBeenCalled();
  });

  it('renders a single-frame replay without degenerate geometry', () => {
    render(<ReplayClipSelector {...makeProps({ totalFrames: 1, range: { startFrame: 0, endFrame: 0 } })} />);

    const start = screen.getByRole('slider', { name: 'Clip start' });
    expect(start).toHaveAttribute('aria-valuenow', '0');
    expect(start).toHaveAttribute('aria-valuemax', '0');
    expect(start.style.left).toBe('0%');
    expect(screen.getByText('0:00.0')).toBeDefined();
    expect(screen.getByRole('button', { name: 'Full length' })).toBeDisabled();
  });

  it('goes quiet when disabled: dead presets, ignored pointer', () => {
    const onChange = vi.fn();
    const { container } = render(<ReplayClipSelector {...makeProps({ disabled: true, onChange })} />);
    mockTrackRect(container);

    const start = screen.getByRole('slider', { name: 'Clip start' });
    expect(screen.getByRole('button', { name: 'Last 30s' })).toBeDisabled();

    fireEvent.pointerDown(start, { button: 0, clientX: 0 });
    fireEvent.pointerMove(window, { clientX: 30 });
    expect(onChange).not.toHaveBeenCalled();
  });

  it('marks the paused tick only when a playhead is given', () => {
    const { container, rerender } = render(
      <ReplayClipSelector {...makeProps({ totalFrames: 101, currentFrame: 42 })} />,
    );
    const marker = container.querySelector('.clip-track__playhead') as HTMLElement;
    expect(marker).not.toBeNull();
    expect(marker.getAttribute('aria-hidden')).toBe('true');
    expect(marker.style.left).toBe('42%');

    rerender(<ReplayClipSelector {...makeProps({ totalFrames: 101 })} />);
    expect(container.querySelector('.clip-track__playhead')).toBeNull();
  });
});
