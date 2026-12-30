import { afterEach, beforeEach, describe, expect, it, type MockInstance, vi } from 'vitest';
import { LogLevel, log } from '../../../util/Logger';
import { StartupTrace } from '../startupTrace';

const initialLevel = log.getLevel();
let debug: MockInstance<typeof log.debug>;
let nowMs = 1000;

const lines = () => debug.mock.calls.map(([, message]) => String(message));

function openTrace(): StartupTrace {
  const trace = StartupTrace.create('inferno');
  if (!trace) throw new Error('Expected an active startup trace');
  return trace;
}

beforeEach(() => {
  nowMs = 1000;
  vi.spyOn(performance, 'now').mockImplementation(() => nowMs);
  log.setLevel(LogLevel.DEBUG);
  debug = vi.spyOn(log, 'debug').mockImplementation(() => {});
});

afterEach(() => {
  vi.restoreAllMocks();
  log.setLevel(initialLevel);
});

describe('StartupTrace', () => {
  it('exists only while Renderer debug logging is on', () => {
    log.setLevel(LogLevel.INFO);
    expect(StartupTrace.create('inferno')).toBeNull();
    log.setLevel(LogLevel.DEBUG);
    expect(StartupTrace.create(undefined)).toBeInstanceOf(StartupTrace);
  });

  it('logs each line once with the scene kind and elapsed time', () => {
    const trace = openTrace();
    trace.note('terrain started');
    nowMs = 1250;
    trace.note('terrain started');
    trace.note('terrain finished');
    expect(lines()).toEqual(['Startup inferno +0ms: terrain started', 'Startup inferno +250ms: terrain finished']);
  });

  it('reports a step failure only before the step finished', () => {
    const trace = openTrace();
    trace.note('scenery finished');
    trace.failed('scenery');
    trace.failed('npc');
    expect(lines()).toEqual(['Startup inferno +0ms: scenery finished', 'Startup inferno +0ms: npc failed']);
  });

  it('logs one failure per step and ignores failures once closed', () => {
    const trace = openTrace();
    trace.failed('terrain');
    trace.failed('terrain');
    trace.abandon();
    trace.failed('player');

    expect(lines()).toEqual([
      'Startup inferno +0ms: terrain failed',
      'Startup inferno +0ms: abandoned: scene replaced',
    ]);
  });

  it('checkpoints the first frame, stays quiet until ready, then completes at the first ready frame', () => {
    const trace = openTrace();
    trace.frameStage('scene build');
    trace.frameStage('scene build');
    trace.frameStage('renderer submission');
    expect(trace.frameReturned()).toBe(false);
    trace.frameStage('scene build');
    expect(trace.frameReturned()).toBe(false);
    trace.sceneReady();
    trace.frameStage('scene build');
    trace.frameStage('renderer submission');
    expect(trace.frameReturned()).toBe(true);
    trace.note('player started');

    expect(lines().map((line) => line.replace('Startup inferno +0ms: ', ''))).toEqual([
      'first frame: scene build starting',
      'first frame: renderer submission starting',
      'first frame: renderer returned',
      'scene ready',
      'first ready frame: scene build starting',
      'first ready frame: renderer submission starting',
      'first ready frame: renderer returned; startup complete',
    ]);
  });

  it('completes at the first frame when the scene was ready before it', () => {
    const trace = openTrace();
    trace.sceneReady();
    expect(trace.frameReturned()).toBe(true);
    expect(lines().at(-1)).toBe('Startup inferno +0ms: first frame: renderer returned; startup complete');
  });

  it('ignores progress after its scene is replaced', () => {
    const trace = openTrace();
    trace.abandon();
    trace.note('terrain finished');
    expect(trace.frameReturned()).toBe(true);
    expect(lines()).toEqual(['Startup inferno +0ms: abandoned: scene replaced']);
  });

  it('closes instead of throwing when logging fails', () => {
    debug.mockImplementation(() => {
      throw new Error('console unavailable');
    });
    const trace = openTrace();
    expect(() => trace.frameStage('scene build')).not.toThrow();
    expect(trace.frameReturned()).toBe(true);
    expect(debug).toHaveBeenCalledOnce();
  });
});
