import { describe, expect, it, vi } from 'vitest';
import type { GameEvent } from '../../core/events/types';
import type { SceneNpcHighlight } from '../../types/npcHighlight';
import type { MechanicsConfig, SimulationState } from '../../types/simulation';
import {
  presentationTimelineKey,
  replayNpcHighlightResolver,
  resolveDisplayLayers,
  resolveFightStartCountdownForDisplay,
  resolveInputPresentationForDisplay,
} from '../GridProviders';

const LIVE_PRESENTATION = {
  armedSpell: 'Ice Barrage',
  inputPresentation: {
    subscribe: () => () => {},
    getRevision: () => 0,
    resolve: () => expect.fail('Nothing is resolved here'),
    getTargetTile: () => [32, 37] as [number, number],
    getStartPositionPreparation: () => null,
  },
  targetTile: [32, 37] as [number, number],
};

describe('resolveInputPresentationForDisplay', () => {
  it('preserves live input presentation during live play', () => {
    expect(resolveInputPresentationForDisplay(false, LIVE_PRESENTATION)).toBe(LIVE_PRESENTATION);
  });

  it('isolates a replay from live input presentation', () => {
    expect(resolveInputPresentationForDisplay(true, LIVE_PRESENTATION)).toEqual({
      armedSpell: null,
      inputPresentation: undefined,
      targetTile: null,
    });
  });
});

describe('replayNpcHighlightResolver', () => {
  const outline: SceneNpcHighlight = { npcName: 'Axe', npcTypeId: 1, mode: 'trueTile', color: '#ffffff' };
  const DECLARED = [outline];
  const NONE: SceneNpcHighlight[] = [];
  const mechanics = (axes: boolean) => ({ mechanicsConfig: { infiniteHealth: false, axes } });

  it('rebuilds the list only when the frame declares another, and starts afresh for other highlights', () => {
    const declare = vi.fn((options: Readonly<Partial<MechanicsConfig>>) => (options.axes ? DECLARED : NONE));
    const withDeclared = vi.fn((declared: readonly SceneNpcHighlight[]) => [...declared]);
    const resolve = replayNpcHighlightResolver(declare, withDeclared);
    const frame = mechanics(true);
    const drawn = resolve(frame);
    expect(drawn).toEqual(DECLARED);
    for (let rendered = 0; rendered < 5; rendered++) expect(resolve(frame)).toBe(drawn);
    expect(declare).toHaveBeenCalledOnce();
    // The next tick's own copy of the same options, then a frame recorded with them off, and back.
    expect(resolve(mechanics(true))).toBe(drawn);
    expect(withDeclared).toHaveBeenCalledOnce();
    expect(resolve(mechanics(false))).toEqual([]);
    expect(resolve(frame)).toEqual(DECLARED);
    // GridProviders makes a new one when the player's or the recorder's highlights change.
    const own = { ...outline, npcTypeId: 2 };
    expect(replayNpcHighlightResolver(declare, (declared) => [own, ...declared])(frame)).toEqual([own, outline]);
  });
});

describe('resolveFightStartCountdownForDisplay', () => {
  it('passes the live countdown through during live play', () => {
    expect(resolveFightStartCountdownForDisplay(false, 'holding')).toBe('holding');
    expect(resolveFightStartCountdownForDisplay(false, 'released')).toBe('released');
    expect(resolveFightStartCountdownForDisplay(false, null)).toBeUndefined();
  });

  it('withholds it from replay and training frames', () => {
    expect(resolveFightStartCountdownForDisplay(true, 'holding')).toBeUndefined();
    expect(resolveFightStartCountdownForDisplay(true, 'released')).toBeUndefined();
  });
});

describe('resolveDisplayLayers', () => {
  const frame = (tick: number) => ({
    state: { currentTick: tick } as SimulationState,
    events: [{ eventId: tick, tick, type: 'x' }] as GameEvent[],
  });
  const live = frame(30);

  it('shows the live fight everywhere during live play', () => {
    expect(resolveDisplayLayers(live, null)).toEqual({ hud: live, scene: live });
  });

  it("gives a training frame to the scene alone: inventory, equipment and the HUD's timeline stay live", () => {
    const shown = frame(19);
    expect(resolveDisplayLayers(live, shown)).toEqual({ hud: live, scene: shown });
  });
});

describe('presentationTimelineKey', () => {
  const base = { encounterKind: 'yama_p3', sceneLoadId: 2, engineId: 3, attempt: 4, shown: 'live' } as const;

  it('changes with each real attempt, so a same-tick replacement is a discontinuity', () => {
    expect(presentationTimelineKey(base)).not.toBe(presentationTimelineKey({ ...base, attempt: 5 }));
  });

  it('separates the live fight, a replay and a training frame', () => {
    const keys = new Set(
      (['live', 'replay', 'training-frame'] as const).map((shown) => presentationTimelineKey({ ...base, shown })),
    );
    expect(keys.size).toBe(3);
  });
});
