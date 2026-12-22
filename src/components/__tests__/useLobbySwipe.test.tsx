// @vitest-environment happy-dom

import { act, fireEvent, render, screen } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import { TOUCH_SLOP_PX } from '../../input/touchHold';
import { useLobbySwipe } from '../useLobbySwipe';

const START = { x: 200, y: 200 };

function Stage({
  enabled = true,
  onStep,
  onRelease,
  onPreview,
  onEnter,
}: {
  enabled?: boolean;
  onStep: (delta: number) => void;
  onRelease: () => void;
  onPreview: () => void;
  onEnter: () => void;
}) {
  const swipe = useLobbySwipe(enabled, onStep);
  return (
    <div {...swipe}>
      <button type="button" className="lobby-explore__world" onPointerUp={onRelease} onClick={onPreview}>
        <span>Zuk</span>
      </button>
      <button type="button" onClick={onEnter}>
        Enter
      </button>
    </div>
  );
}

function setup(enabled = true) {
  const props = { onStep: vi.fn(), onRelease: vi.fn(), onPreview: vi.fn(), onEnter: vi.fn() };
  const view = render(<Stage enabled={enabled} {...props} />);
  return { ...props, ...view, props, station: screen.getByText('Zuk'), enter: screen.getByText('Enter') };
}

function send(target: EventTarget, type: string, dx = 0, dy = 0, init: PointerEventInit = {}) {
  act(() => {
    target.dispatchEvent(
      new PointerEvent(type, {
        bubbles: true,
        cancelable: true,
        pointerType: 'touch',
        pointerId: 3,
        isPrimary: true,
        clientX: START.x + dx,
        clientY: START.y + dy,
        ...init,
      }),
    );
  });
}

/** The click a browser sends after a release; `detail` 1 marks it as a pointer's. */
function browserClick(target: EventTarget) {
  act(() => {
    target.dispatchEvent(new MouseEvent('click', { bubbles: true, cancelable: true, detail: 1 }));
  });
}

function drag(target: EventTarget, dx: number, dy = 0, init: PointerEventInit = {}) {
  send(target, 'pointerdown', 0, 0, init);
  send(target, 'pointermove', dx, dy, init);
  send(target, 'pointerup', dx, dy, init);
}

describe('useLobbySwipe', () => {
  it.each([
    ['left', -60, 1],
    ['right', 60, -1],
  ])('steps once on release of a swipe %s, without previewing the station under it', (_, dx, delta) => {
    const { station, onStep, onPreview } = setup();
    send(station, 'pointerdown');
    send(station, 'pointermove', dx);
    expect(onStep).not.toHaveBeenCalled();
    send(station, 'pointerup', dx, 10);
    browserClick(station);
    expect(onStep).toHaveBeenCalledExactlyOnceWith(delta);
    expect(onPreview).not.toHaveBeenCalled();
  });

  // A step can unmount the pressed station, which would then never clear its pressed state.
  it('steps only after the pressed station has seen its release', () => {
    const { station, onStep, onRelease } = setup();
    drag(station, -60);
    expect(onRelease).toHaveBeenCalledOnce();
    expect(onRelease).toHaveBeenCalledBefore(onStep);
  });

  it('leaves a tap that wobbles inside the slop to its own click', () => {
    const { station, onStep, onPreview } = setup();
    drag(station, TOUCH_SLOP_PX - 1);
    browserClick(station);
    expect(onPreview).toHaveBeenCalledOnce();
    expect(onStep).not.toHaveBeenCalled();
  });

  it.each([
    ['vertical', 5, 80],
    ['diagonal', 60, 60],
    ['short', TOUCH_SLOP_PX * 2 - 1, 0],
  ])('neither steps nor previews on a %s drag', (_, dx, dy) => {
    const { station, onStep, onPreview } = setup();
    drag(station, dx, dy);
    browserClick(station);
    expect(onStep).not.toHaveBeenCalled();
    expect(onPreview).not.toHaveBeenCalled();
  });

  it('calls the swipe off when the finger slides back', () => {
    const { station, onStep, onPreview } = setup();
    send(station, 'pointerdown');
    send(station, 'pointermove', -80);
    send(station, 'pointerup', -2);
    browserClick(station);
    expect(onStep).not.toHaveBeenCalled();
    expect(onPreview).not.toHaveBeenCalled();
  });

  it('does not eat the next real tap when the browser sent no click for the swipe', () => {
    const { station, enter, onStep, onEnter } = setup();
    drag(station, -60);
    drag(enter, 0);
    browserClick(enter);
    expect(onStep).toHaveBeenCalledOnce();
    expect(onEnter).toHaveBeenCalledOnce();
  });

  it('forgets a canceled touch, and the next tap still previews', () => {
    const { station, onStep, onPreview } = setup();
    send(station, 'pointerdown');
    send(station, 'pointermove', -60);
    send(station, 'pointercancel', -60);
    send(station, 'pointerup', -60);
    expect(onStep).not.toHaveBeenCalled();
    drag(station, 0);
    browserClick(station);
    expect(onPreview).toHaveBeenCalledOnce();
  });

  it.each(['the same strip', 'the world'])('selects nothing once a second finger lands on %s', (where) => {
    const { station, onStep, onPreview } = setup();
    const second = { pointerId: 4, isPrimary: false };
    const other = where === 'the world' ? document.body : station;
    send(station, 'pointerdown');
    send(other, 'pointerdown', 40, 0, second);
    send(other, 'pointermove', 100, 0, second);
    send(other, 'pointerup', 100, 0, second);
    send(station, 'pointerup', -60);
    browserClick(station);
    expect(onStep).not.toHaveBeenCalled();
    expect(onPreview).not.toHaveBeenCalled();
  });

  it('accepts left-button drags only, and ignores presses on the launch controls', () => {
    const { station, enter, onStep, onPreview, onEnter } = setup();
    drag(station, -60, 0, { pointerType: 'mouse', button: 2 });
    expect(onStep).not.toHaveBeenCalled();
    drag(station, -60, 0, { pointerType: 'mouse' });
    browserClick(station);
    drag(enter, -60);
    browserClick(enter);
    expect(onStep).toHaveBeenCalledExactlyOnceWith(1);
    expect(onPreview).not.toHaveBeenCalled();
    expect(onEnter).toHaveBeenCalledOnce();
  });

  it('reads horizontal or vertical wheel input without following the tail of one gesture', () => {
    const { station, onStep } = setup();
    // happy-dom's WheelEvent constructor drops the modifier.
    fireEvent(station, Object.assign(new WheelEvent('wheel', { bubbles: true, deltaY: 100 }), { ctrlKey: true }));
    fireEvent.wheel(station, { deltaY: 6, deltaMode: 0 });
    expect(onStep).not.toHaveBeenCalled();
    fireEvent.wheel(station, { deltaY: 20 });
    fireEvent.wheel(station, { deltaY: 60 });
    expect(onStep).toHaveBeenCalledExactlyOnceWith(1);
    fireEvent.wheel(station, { deltaX: -100, deltaY: 8 });
    expect(onStep).toHaveBeenLastCalledWith(-1);
  });

  it('does nothing while disabled, including to a swipe already underway', () => {
    const { station, onStep, onPreview, rerender, props } = setup();
    send(station, 'pointerdown');
    rerender(<Stage enabled={false} {...props} />);
    send(station, 'pointerup', -60);
    drag(station, -60);
    browserClick(station);
    expect(onStep).not.toHaveBeenCalled();
    expect(onPreview).toHaveBeenCalledOnce();
  });
});
