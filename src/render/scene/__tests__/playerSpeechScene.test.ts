import { beforeEach, describe, expect, it } from 'vitest';
import { type GameEvent, PLAYER_OVERHEAD_TEXT_CYCLES } from '../../../core/events/types';
import { SimulationEngine } from '../../../core/SimulationEngine';
import { LobbyEncounter } from '../../../encounters/lobby/LobbyEncounter';
import { PrayerType, type SimulationState } from '../../../types/simulation';
import type { Projection2D } from '../../core/camera';
import type { RenderQueue } from '../../core/commands';
import type { PlayerSpeechInput } from '../../overlay/overheadSpeech';
import { SceneCompositor } from '../SceneCompositor';
import type { RenderContext } from '../types';

const projection: Projection2D = {
  tileToScreen: (tile) => ({ x: tile.x * 10, y: tile.y * 10 - (tile.level ?? 0) * 40 }),
  tileDeltaToScreen: (delta) => delta,
  screenToTile: () => null,
  tilePolygonScreen: () => [],
};
const viewport = { width: 800, height: 600, dpr: 1 };

let baseState: SimulationState;

beforeEach(() => {
  baseState = {
    ...new SimulationEngine({ encounter: new LobbyEncounter(), combatSeed: 1 }).getState(),
    currentTick: 10,
    playerPosition: [30, 30],
    playerPreviousPosition: [30, 30],
    playerMovementPath: [],
    activePrayer: PrayerType.ProtectMelee,
    npcs: [],
  };
});

function context(tick: number, overrides: Partial<RenderContext> = {}): RenderContext {
  return {
    simulationState: { ...baseState, currentTick: tick },
    events: [],
    options: {
      renderMode: '3d',
      showCoordinates: false,
      showNpcClickbox: false,
      showTileMarkers: false,
      showTileMarkerLabels: false,
      showLineMarkers: false,
      showLineMarkerLabels: false,
      smoothTerrain: false,
      brightness: 1,
      contrast: 1,
      saturation: 1,
      encounterDebugFlags: {},
    },
    interaction: { hoveredTile: null, targetTile: null },
    interpolatedTick: tick + 0.5,
    frameDeltaMs: 16,
    speedMultiplier: 1,
    timeline: { timelineKey: 'live', paused: false },
    ...overrides,
  };
}

const said = (queue: RenderQueue) =>
  (queue.overheadTexts ?? []).filter((text) => text.key === 'player-speech').map((text) => text.text);

describe('the local player’s speech (training’s demonstrator)', () => {
  // In the lines' ticks; the scene's displayed tick 10 is the lines' tick 2.
  const speech: PlayerSpeechInput = {
    lines: [
      { tick: 3, ticks: 2, text: 'Ranged tell: switch to Protect from Missiles.' },
      { tick: 6, ticks: 3, text: 'Now attack.' },
    ],
    tickOffset: -8,
  };

  it('says each line from its tick for its ticks, on the displayed tick mapped through the offset', () => {
    const scene = new SceneCompositor();
    expect(
      [10, 11, 12, 13, 14, 16, 17].map((tick) =>
        said(scene.build(context(tick, { playerSpeech: speech }), projection, viewport)),
      ),
    ).toEqual([
      [],
      [speech.lines[0].text],
      [speech.lines[0].text],
      [],
      [speech.lines[1].text],
      [speech.lines[1].text],
      [],
    ]);
  });

  it('says it in the 2D view too, and nothing without the input', () => {
    const scene = new SceneCompositor();
    const twoD = context(11, { playerSpeech: speech });
    twoD.options = { ...twoD.options, renderMode: '2d' };
    expect(said(scene.build(twoD, projection, viewport))).toEqual([speech.lines[0].text]);
    expect(said(scene.build(context(11), projection, viewport))).toEqual([]);
  });

  it('is drawn only: the state it is drawn from is left as it was', () => {
    const scene = new SceneCompositor();
    const ctx = context(11, { playerSpeech: speech });
    const before = structuredClone({ ...ctx.simulationState, eventLog: [] });
    scene.build(ctx, projection, viewport);
    expect({ ...ctx.simulationState, eventLog: [] }).toEqual(before);
    expect(ctx.events).toEqual([]);
  });
});

describe('the local player’s own overhead chat (a say from the simulation)', () => {
  const burn: GameEvent = {
    type: 'overhead_text',
    eventId: 1,
    tick: 10,
    anchor: { kind: 'actor', actorId: 'player' },
    overheadText: 'Burn with me!',
    durationCycles: PLAYER_OVERHEAD_TEXT_CYCLES,
  };
  const chat = (queue: RenderQueue) =>
    (queue.overheadTexts ?? []).filter((text) => text.key === 'player-overhead-text').map((text) => text.text);

  it('says it over the player’s head for a player’s 150 cycles, in 3D and 2D', () => {
    for (const renderMode of ['3d', '2d'] as const) {
      const scene = new SceneCompositor();
      const shown = [10, 11, 12, 13, 14, 15].map((tick) => {
        const ctx = context(tick, tick === 10 ? { events: [burn] } : {});
        ctx.options = { ...ctx.options, renderMode };
        return chat(scene.build(ctx, projection, viewport));
      });
      // Through tick 14, the fifth tick from 10; gone by 15.
      expect(shown, renderMode).toEqual([...Array(5).fill([burn.overheadText]), []]);
    }
  });

  it('stands where training’s speech does, which takes the spot while it shows', () => {
    const scene = new SceneCompositor();
    const queue = scene.build(context(10, { events: [burn] }), projection, viewport);
    // Once: not also as an NPC's overhead text.
    expect((queue.overheadTexts ?? []).map((text) => text.key)).toEqual(['player-overhead-text']);
    const own = (queue.overheadTexts ?? []).find((text) => text.key === 'player-overhead-text');
    const training = new SceneCompositor().build(
      context(10, { playerSpeech: { lines: [{ tick: 10, ticks: 1, text: 'x' }], tickOffset: 0 } }),
      projection,
      viewport,
    );
    const speech = (training.overheadTexts ?? []).find((text) => text.key === 'player-speech');
    expect(own && [own.screenX, own.screenY]).toEqual(speech && [speech.screenX, speech.screenY]);

    const both = new SceneCompositor().build(
      context(10, { events: [burn], playerSpeech: { lines: [{ tick: 10, ticks: 1, text: 'x' }], tickOffset: 0 } }),
      projection,
      viewport,
    );
    expect(said(both)).toEqual(['x']);
    expect(chat(both)).toEqual([]);
  });
});
