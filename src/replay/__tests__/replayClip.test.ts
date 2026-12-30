import { afterEach, describe, expect, it } from 'vitest';
import { interpolateCursor, projectActiveClicks, projectActiveHolds } from '../../components/replayCursorProjection';
import { setArenaConfig } from '../../core/constants';
import { ReplayRecorder, type ReplayRecorderData } from '../../core/ReplayRecorder';
import { isReplayTrackAvailable } from '../../core/replayCaptureCoverage';
import { getReplayDurationMs } from '../../core/replayDuration';
import { buildReplayMenuTimeline, replayMenuStateAt } from '../../core/replayMenu';
import { presentationStateAt, type ReplayOverlays } from '../../core/replayPresentation';
import { interpolateReplayViewportState } from '../../render/projections/replayViewportMapper';
import { recordCapacityFixture } from '../../test/helpers/replayCapacityFixture';
import { freshReplayCapture, REPLAY_CAPTURE_TRACKS } from '../format/capture';
import { clipReplayData, ReplayClipRangeError } from '../replayClip';
import { normalizeReplayPluginSettings } from '../replayPluginSettings';

afterEach(() => setArenaConfig({ bounds: null, walkableTiles: null, collisionMap: null }, true));

/** A recording installed in a recorder and exported again, as playback holds it. */
function reloaded(data: ReplayRecorderData): ReplayRecorderData {
  const recorder = new ReplayRecorder();
  recorder.load(data);
  return recorder.exportData();
}

describe('clipReplayData', () => {
  it('rebases frame starts and keeps late-tick timing with its frame', () => {
    const source = recordCapacityFixture(4).exportData();
    const timing = { lateByMs: 100, rafGapMs: 116, tickWorkMs: 3 };
    const frames = source.frames.map((frame, index) => ({
      ...frame,
      startMs: [0, 600, 1300, 1900][index],
      ...(index === 2 ? { timing } : {}),
    }));

    const clip = clipReplayData({ ...source, frames }, { startFrame: 1, endFrame: 3 });

    expect(clip.frames.map((frame) => frame.startMs)).toEqual([0, 700, 1300]);
    expect(clip.frames[1]?.timing).toEqual(timing);
    expect(clip.clip?.durationMs).toBe(1300);
  });

  it('keeps the destination tile shown on each kept tick, and the plugin settings', () => {
    const source = recordCapacityFixture(4).exportData();
    const plugins = normalizeReplayPluginSettings({ settings: { tickCounterMax: 7 } });
    const overlays: ReplayOverlays = {
      tileMarkers: [],
      showTileMarkers: true,
      showTileMarkerLabels: true,
      lineMarkers: [],
      showLineMarkers: true,
      showLineMarkerLabels: true,
      lineMarkerWidth: 1,
      ...(plugins ? { plugins } : {}),
    };
    const destinations: ([number, number] | null)[] = [null, [5, 6], [7, 8], null];
    const frames = source.frames.map((frame, index) => ({
      ...frame,
      uiState: { ...frame.uiState, destinationTile: destinations[index] },
    }));

    const capture = { ...source.capture, overlays: source.capture.cursorSamples };

    const clip = reloaded(clipReplayData({ ...source, frames, overlays, capture }, { startFrame: 1, endFrame: 3 }));

    expect(clip.frames.map((frame) => frame.uiState.destinationTile)).toEqual([[5, 6], [7, 8], null]);
    expect(clip.overlays).toEqual(overlays);
    expect(clip.overlays?.plugins?.settings.tickCounterMax).toBe(7);
  });

  it("projects opening clicks before the clip's own, without a finger mark", () => {
    const track = {
      samples: [],
      clicks: [{ tMs: 100, x: 260, y: 190, insideFrame: true, type: 'ui' as const, touch: true as const }],
      openingClicks: [{ type: 'red' as const, x: 10, y: 20, elapsedMs: 50 }],
    };

    const [opening, finger] = projectActiveClicks(track, 200);

    expect(opening).toMatchObject({ key: 'opening-click:0', occurrence: -1, elapsedMs: 250, x: 10, y: 20 });
    expect(opening).not.toHaveProperty('touch');
    expect(finger).toMatchObject({ touch: true });
  });

  it('preserves incoming and outgoing equal-time cursor transitions through a reload', () => {
    const source = {
      ...recordCapacityFixture(3).exportData(),
      presentationSamples: recordCapacityFixture(1).exportData().presentationSamples,
      cursorSamples: [
        { tMs: 580, x: 0, y: 0, insideFrame: true },
        { tMs: 620, x: 100, y: 0, insideFrame: true },
        { tMs: 620, x: 0, y: 0, insideFrame: false },
      ],
      cursorClicks: [],
    };
    const clip = reloaded(clipReplayData(source, { startFrame: 1, endFrame: 2 }));
    for (const time of [0, 10, 19, 20, 21]) {
      expect(interpolateCursor({ samples: clip.cursorSamples, clicks: clip.cursorClicks }, time)).toEqual(
        interpolateCursor({ samples: source.cursorSamples, clicks: source.cursorClicks }, time + 600),
      );
    }
  });

  it.each([
    ['finger', true],
    ['mouse', false],
  ])('keeps the %s that made each cursor sample and click across a cut and a reload', (_device, touch) => {
    const finger = touch ? { touch: true as const } : {};
    const menu = {
      x: 10,
      y: 10,
      scale: 1,
      hoveredIndex: -1,
      submenuParentIndex: -1,
      hoveredSubmenuIndex: -1,
      submenuPosition: null,
      entries: [{ action: 'Walk here' }],
      ...(touch ? { rowHeight: 28, scrollTop: 0 } : {}),
    };
    const source = {
      ...recordCapacityFixture(3).exportData(),
      presentationSamples: recordCapacityFixture(1).exportData().presentationSamples,
      cursorSamples: [
        // The clip's opening anchor, then a press that a menu opens from.
        { tMs: 580, x: 0, y: 0, insideFrame: true, ...finger },
        { tMs: 700, x: 40, y: 20, insideFrame: true, pinned: true as const, ...finger },
        { tMs: 1100, x: 60, y: 20, insideFrame: true, ...finger },
      ],
      cursorClicks: [
        { tMs: 590, x: 25, y: 0, insideFrame: true, type: 'red' as const, ...finger },
        // Choosing from the menu, after it opened.
        { tMs: 1050, x: 50, y: 0, insideFrame: true, type: 'yellow' as const, ...finger },
      ],
      menuEvents: [{ kind: 'open' as const, tMs: 1000, state: menu }],
    };

    const clip = clipReplayData(source, { startFrame: 1, endFrame: 2 });
    for (const data of [clip, reloaded(clip)]) {
      expect(data.cursorSamples.length).toBeGreaterThan(0);
      expect(data.cursorSamples[0]).toMatchObject({ tMs: 0, pinned: true });
      for (const sample of data.cursorSamples) expect(sample.touch === true).toBe(touch);
      expect(data.cursorClicks.map((click) => click.touch === true)).toEqual([touch]);
      // A click already in progress at the cut keeps no device (`ReplayOpeningClick`).
      expect(data.clip?.openingClicks).toEqual([{ type: 'red', x: 25, y: 0, elapsedMs: 10 }]);
      const holds = projectActiveHolds(
        { samples: data.cursorSamples, clicks: data.cursorClicks },
        data.menuEvents ?? [],
        400,
      );
      expect(holds).toEqual(touch ? [expect.objectContaining({ x: 40, y: 20, elapsedMs: 0 })] : []);
    }
  });

  it.each([
    ['long before the cut', 100, 300],
    ['with its mark still showing at the cut', 5400, 5800],
  ])('shows no fresh hold for a touch menu opened %s', (_when, pressMs, openMs) => {
    const source = {
      ...recordCapacityFixture(12).exportData(),
      presentationSamples: recordCapacityFixture(1).exportData().presentationSamples,
      cursorSamples: [{ tMs: pressMs, x: 40, y: 20, insideFrame: true, pinned: true as const, touch: true as const }],
      cursorClicks: [],
      menuEvents: [
        {
          kind: 'open' as const,
          tMs: openMs,
          state: {
            x: 10,
            y: 10,
            scale: 1,
            hoveredIndex: -1,
            submenuParentIndex: -1,
            hoveredSubmenuIndex: -1,
            submenuPosition: null,
            entries: [{ action: 'Walk here' }],
            rowHeight: 28,
            scrollTop: 0,
          },
        },
      ],
    };
    const clip = clipReplayData(source, { startFrame: 10, endFrame: 11 });
    for (const data of [clip, reloaded(clip)]) {
      // Still open under a finger at the cut, but not opened there.
      expect(data.menuEvents?.[0]).toMatchObject({ kind: 'open', tMs: 0 });
      expect(data.cursorSamples[0]).toMatchObject({ tMs: 0, touch: true });
      const track = { samples: data.cursorSamples, clicks: data.cursorClicks };
      for (const time of [0, 100, 499]) expect(projectActiveHolds(track, data.menuEvents ?? [], time)).toEqual([]);
    }
  });

  it('retains the elapsed age of opening click feedback without moving the cursor', () => {
    const source = {
      ...recordCapacityFixture(4).exportData(),
      presentationSamples: recordCapacityFixture(1).exportData().presentationSamples,
      cursorSamples: [
        { tMs: 580, x: 0, y: 0, insideFrame: true },
        { tMs: 620, x: 100, y: 0, insideFrame: true },
      ],
      cursorClicks: [{ tMs: 590, x: 25, y: 0, insideFrame: true, type: 'red' as const }],
    };
    const recorder = new ReplayRecorder();
    recorder.load(clipReplayData(source, { startFrame: 1, endFrame: 3 }));
    expect(projectActiveClicks(recorder.getCursorTrack(), 0)).toMatchObject([{ elapsedMs: 10, x: 25, type: 'red' }]);
    expect(projectActiveClicks(recorder.getCursorTrack(), 590)).toEqual([]);
    expect(interpolateCursor(recorder.getCursorTrack(), 0)).toEqual({ x: 50, y: 0 });
    const recut = clipReplayData(recorder.exportData(), { startFrame: 0, endFrame: 1 });
    recorder.load(recut);
    expect(projectActiveClicks(recorder.getCursorTrack(), 0)).toMatchObject([{ elapsedMs: 10 }]);
  });

  it('keeps absolute engine snapshots and drops excluded history when selecting inclusive tick boundaries', () => {
    const source = recordCapacityFixture(8).exportData();
    const before = structuredClone(source);

    const clip = clipReplayData(source, { startFrame: 2, endFrame: 5 });

    expect(clip.frames.map((frame) => frame.tick)).toEqual([2, 3, 4, 5]);
    expect(clip.frames.map((frame) => frame.state.currentTick)).toEqual(
      source.frames.slice(2, 6).map((frame) => frame.state.currentTick),
    );
    expect(clip.frames[0]?.state).toBe(source.frames[2]?.state);
    expect(clip.clip).toMatchObject({ sourceStartFrame: 2, durationMs: 1800 });
    expect(clip.damageHistory).toEqual(
      source.damageHistory.slice(source.frames[1]?.damageHistoryLength, source.frames[5]?.damageHistoryLength),
    );
    expect(clip.frames.map((frame) => frame.damageHistoryLength)).toEqual(
      source.frames
        .slice(2, 6)
        .map((frame) => frame.damageHistoryLength - (source.frames[1]?.damageHistoryLength ?? 0)),
    );
    expect(source).toEqual(before);
  });

  it('retains full-range identity and the original final ancillary tail', () => {
    const source = recordCapacityFixture(4).exportData();

    const clip = clipReplayData(source, { startFrame: 0, endFrame: 3 });

    expect(clip).toBe(source);
    expect(clip.clip).toBeUndefined();
    expect(clip.cursorSamples.at(-1)?.tMs).toBeGreaterThan(1800);
  });

  it('injects held layout, modifiers, camera and an already open menu at zero', () => {
    const source = recordCapacityFixture(6).exportData();
    const startMs = 600;

    const clip = clipReplayData(source, { startFrame: 1, endFrame: 3 });

    expect(clip.presentationSamples[0]).toEqual({
      tMs: 0,
      state: presentationStateAt(source.presentationSamples, startMs),
    });
    expect(clip.modifierSamples?.[0]).toEqual({ tMs: 0, mask: 1, buttons: 1 });
    expect(clip.viewportSamples[0]).toEqual({
      tMs: 0,
      viewportState: interpolateReplayViewportState(source.viewportSamples, startMs, source.frames[1]?.viewportState),
    });
    expect(replayMenuStateAt(buildReplayMenuTimeline(clip.menuEvents ?? []), 0)).toEqual(
      replayMenuStateAt(buildReplayMenuTimeline(source.menuEvents ?? []), startMs),
    );
    expect(clip.menuEvents?.[0]?.kind).toBe('open');
    expect(clip.menuEvents?.at(-1)).toEqual({ kind: 'close', tMs: 590 });
    for (const track of [
      clip.cursorSamples,
      clip.cursorClicks,
      clip.presentationSamples,
      clip.viewportSamples,
      clip.modifierSamples ?? [],
      clip.menuEvents ?? [],
    ]) {
      expect(track.every((sample) => sample.tMs >= 0 && sample.tMs <= 1200)).toBe(true);
    }
  });

  it.each([false, true])('preserves cursor interpolation and held gaps at both boundaries (gap=%s)', (gap) => {
    const source: ReplayRecorderData = {
      ...recordCapacityFixture(5).exportData(),
      presentationSamples: recordCapacityFixture(1).exportData().presentationSamples,
      cursorSamples: [
        { tMs: gap ? 100 : 580, x: 10, y: 20, insideFrame: true },
        { tMs: 620, x: 100, y: 200, insideFrame: true },
        { tMs: 1170, x: 150, y: 100, insideFrame: true },
        { tMs: 1220, x: 250, y: 50, insideFrame: true },
      ],
      cursorClicks: [{ tMs: 1190, x: 200, y: 75, insideFrame: true, type: 'ui' }],
    };

    const clip = clipReplayData(source, { startFrame: 1, endFrame: 2 });

    for (const time of [0, 5, 15, 20, 100, 200, 499, 570, 575, 590, 595, 600]) {
      const actual = interpolateCursor(
        { samples: clip.cursorSamples, clicks: clip.cursorClicks, presentationSamples: clip.presentationSamples },
        time,
      );
      const expected = interpolateCursor(
        { samples: source.cursorSamples, clicks: source.cursorClicks, presentationSamples: source.presentationSamples },
        time + 600,
      );
      expect(actual?.x).toBeCloseTo(expected?.x ?? NaN, 8);
      expect(actual?.y).toBeCloseTo(expected?.y ?? NaN, 8);
    }
  });

  it.each([300, 600, 900, 1200, 1500])('rebases capture cutoff %s without inventing availability', (stoppedAtMs) => {
    const baseline = recordCapacityFixture(4).exportData();
    const stopped = { provenance: 'bounded-v1', stoppedAtMs, reason: 'entry-limit' } as const;
    const source = {
      ...baseline,
      capture: {
        ...freshReplayCapture(),
        cursorSamples: stopped,
        cursorClicks: stopped,
        presentationSamples: stopped,
        modifierSamples: stopped,
        menuEvents: stopped,
        viewportSamples: stopped,
      },
    };

    const clip = clipReplayData(source, { startFrame: 1, endFrame: 2 });

    expect(clip.capture?.cursorSamples.stoppedAtMs).toBe(stoppedAtMs > 1200 ? null : Math.max(0, stoppedAtMs - 600));
    for (const track of REPLAY_CAPTURE_TRACKS) {
      for (const time of [0, 299, 300, 600])
        expect(isReplayTrackAvailable(clip.capture, track, time)).toBe(
          isReplayTrackAvailable(source.capture, track, time + 600),
        );
    }
    if (stoppedAtMs <= 600) {
      expect(clip.cursorSamples).toEqual([]);
      expect(clip.presentationSamples).toEqual([]);
      expect(clip.modifierSamples).toEqual([]);
      expect(clip.menuEvents).toEqual([]);
    }
    expect(() => new ReplayRecorder().load(clip)).not.toThrow();
  });

  it('keeps unrecorded tracks unrecorded when clipping', () => {
    const { menuEvents: _menus, ...recorded } = recordCapacityFixture(3).exportData();
    const notRecorded = { provenance: 'not-recorded', stoppedAtMs: null, reason: null } as const;
    const source: ReplayRecorderData = {
      ...recorded,
      modifierSamples: [],
      capture: { ...recorded.capture, modifierSamples: notRecorded, menuEvents: notRecorded },
    };

    const clip = clipReplayData(source, { startFrame: 1, endFrame: 2 });

    expect(clip.modifierSamples).toEqual([]);
    expect(clip).not.toHaveProperty('menuEvents');
    expect(clip.capture.modifierSamples.provenance).toBe('not-recorded');
    expect(clip.capture.menuEvents.provenance).toBe('not-recorded');
  });

  it('survives a real engine recording, recorder load and re-clipping', () => {
    const source = recordCapacityFixture(10).exportData();
    const clip = clipReplayData(source, { startFrame: 2, endFrame: 8 });
    const recorder = new ReplayRecorder();

    recorder.load(clip);
    const shorter = reloaded(clipReplayData(recorder.exportData(), { startFrame: 1, endFrame: 3 }));

    expect(recorder.getClip()).toMatchObject({ sourceStartFrame: 2, durationMs: 3600 });
    expect(shorter.clip).toMatchObject({ sourceStartFrame: 3, durationMs: 1200 });
    expect(shorter.frames.map((frame) => frame.tick)).toEqual([3, 4, 5]);
    expect(clipReplayData(shorter, { startFrame: 0, endFrame: 2 })).toBe(shorter);
  });

  it('caps click tails at the selected endpoint and represents a one-frame selection at zero duration', () => {
    const source = recordCapacityFixture(4).exportData();
    const clipped = clipReplayData(source, { startFrame: 1, endFrame: 2 });
    const clip = {
      ...clipped,
      cursorClicks: [{ tMs: 600, x: 10, y: 20, insideFrame: true, type: 'ui' }],
    } satisfies ReplayRecorderData;

    // The click's tail would run the whole recording past the endpoint; the clip ends there.
    const trackDuration = getReplayDurationMs(
      clip.frames,
      { samples: clip.cursorSamples, clicks: clip.cursorClicks },
      { samples: clip.viewportSamples },
      clip.modifierSamples,
      clip.menuEvents,
      clip.presentationSamples,
      clip.capture,
    );

    expect(trackDuration).toBeGreaterThan(600);
    expect(clip.clip?.durationMs).toBe(600);
    expect(clipReplayData(source, { startFrame: 2, endFrame: 2 }).clip).toMatchObject({
      sourceStartFrame: 2,
      durationMs: 0,
    });
  });

  it('preserves run-start provenance for end-only trimming and clears metadata on recorder reset', () => {
    const source = recordCapacityFixture(4).exportData();
    const recorder = new ReplayRecorder();
    recorder.load(clipReplayData(source, { startFrame: 0, endFrame: 2 }));
    expect(recorder.getClip()?.sourceStartFrame).toBe(0);

    recorder.clear();

    expect(recorder.getClip()).toBeNull();
    expect(recorder.exportData()).not.toHaveProperty('clip');
  });

  it.each([11, 12])('rehydrates retained damage including the first selected tick %s', (startFrame) => {
    const source = recordCapacityFixture(24).exportData();
    expect(source.damageHistory.some((entry) => entry.tick < 12)).toBe(true);
    expect(source.damageHistory.some((entry) => entry.tick >= 12 && entry.tick <= 20)).toBe(true);
    const clip = clipReplayData(source, { startFrame, endFrame: 20 });
    const recorder = new ReplayRecorder();

    recorder.load(clip);

    expect(recorder.getFrame(0)?.state.damageHistory).toEqual(
      source.damageHistory.filter((entry) => entry.tick === startFrame),
    );
    expect(recorder.getFrame(20 - startFrame)?.state.damageHistory).toEqual(
      source.damageHistory.filter((entry) => entry.tick >= startFrame && entry.tick <= 20),
    );
  });

  it('drops the clip and its opening clicks when a new run starts recording', () => {
    const source = recordCapacityFixture(4).exportData();
    const recorder = new ReplayRecorder();
    recorder.load({
      ...clipReplayData(source, { startFrame: 1, endFrame: 3 }),
      clip: { sourceStartFrame: 1, durationMs: 1200, openingClicks: [{ type: 'red', x: 1, y: 2, elapsedMs: 10 }] },
    });
    expect(recorder.getCursorTrack().openingClicks).toHaveLength(1);

    recorder.startRun(source.runConfig!);

    expect(recorder.getClip()).toBeNull();
    expect(recorder.getCursorTrack()).not.toHaveProperty('openingClicks');
  });

  it('removes the playback cap when forking a genuine run-start prefix to resume recording', () => {
    const source = recordCapacityFixture(4).exportData();
    const recorder = new ReplayRecorder();
    recorder.load(clipReplayData(source, { startFrame: 0, endFrame: 2 }));

    recorder.forkAt(1, 1000);

    expect(recorder.getClip()).toBeNull();
    expect(recorder.exportData()).not.toHaveProperty('clip');
  });

  it('refuses to fork a clip cut after its run start, leaving it whole', () => {
    const source = recordCapacityFixture(6).exportData();
    const recorder = new ReplayRecorder();
    recorder.load(clipReplayData(source, { startFrame: 2, endFrame: 5 }));
    const before = recorder.exportData();
    expect(recorder.isMidRunClip()).toBe(true);

    recorder.forkAt(1, 1000);

    expect(recorder.exportData()).toEqual(before);
    expect(recorder.isMidRunClip()).toBe(true);
  });

  it('reports only a clip cut after its run start as mid-run', () => {
    const source = recordCapacityFixture(4).exportData();
    const recorder = new ReplayRecorder();
    expect(recorder.isMidRunClip()).toBe(false);
    recorder.load(clipReplayData(source, { startFrame: 0, endFrame: 2 }));
    expect(recorder.isMidRunClip()).toBe(false);
    recorder.load(clipReplayData(source, { startFrame: 1, endFrame: 2 }));
    expect(recorder.isMidRunClip()).toBe(true);
  });

  it.each([
    { startFrame: -1, endFrame: 2 },
    { startFrame: 2, endFrame: 1 },
    { startFrame: 0, endFrame: 4 },
    { startFrame: 0.5, endFrame: 1 },
    { startFrame: NaN, endFrame: 1 },
  ])('rejects invalid inclusive range %j', (range) => {
    const source = recordCapacityFixture(4).exportData();

    expect(() => clipReplayData(source, range)).toThrow(ReplayClipRangeError);
  });

  it('rejects an empty recording rather than inventing a first frame', () => {
    const source = new ReplayRecorder().exportData();

    expect(() => clipReplayData(source, { startFrame: 0, endFrame: 0 })).toThrow(ReplayClipRangeError);
  });
});
