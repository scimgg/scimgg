// @vitest-environment happy-dom

import { act, cleanup, render } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { ContextMenuProvider } from '../../../components/ContextMenu';
import { Minimap } from '../../../components/Minimap';
import { TooltipProvider } from '../../../components/Tooltip';
import { ReplayFrameProvider } from '../../../contexts/ReplayFrameContext';
import { clearResolvedArenaConfigs } from '../../../core/constants';
import type { Encounter } from '../../../core/encounters/types';
import type { PartnerSetup } from '../../../core/players/partnerSetup';
import { ReplayRecorder } from '../../../core/ReplayRecorder';
import { ReplayFrameStore } from '../../../core/replayFrameStore';
import { SimulationEngine } from '../../../core/SimulationEngine';
import {
  createOlmTestObjTypeLoader,
  headLaunchesOf,
  RisenOlmEncounter,
  restoreArenaGlobalsAfterEach,
} from '../../../encounters/greatOlm/__tests__/olmTestHelpers';
import { YamaEncounter } from '../../../encounters/yamaP3/YamaEncounter';
import { createEmptyCombatSupplies } from '../../../types/encounterLoadout';
import { createEmptyInventory } from '../../../types/inventory';
import { createDefaultStats } from '../../../types/playerState';
import type { Coordinate, MechanicsConfig } from '../../../types/simulation';
import { animationFrames } from '../../../util/animationFrames';
import type { RenderQueue } from '../../core/commands';
import { settleGhostLoads } from '../../ghost/__tests__/ghostFixtures';
import { bodyOf, context, in2D, loadedScene } from './partnerSceneFixtures';

/** A dead partner's body in the fight's own rules and in everything that draws it, on the same ticks. */

restoreArenaGlobalsAfterEach();
beforeEach(() => clearResolvedArenaConfigs());
afterEach(() => {
  cleanup();
  animationFrames.clock.reset();
  vi.restoreAllMocks();
});

const PARTNER = 'partner:1';
const LABEL = 'Fallen';
/** The tick of the lethal hit. */
const DIED = 1;
const LAST_TICK = DIED + 10;

function fight(encounter: Encounter, user: Coordinate, partner: Coordinate, mechanics: Partial<MechanicsConfig>) {
  const setup: PartnerSetup = {
    slot: 1,
    roleId: 'idle',
    label: LABEL,
    params: {},
    options: {},
    loadout: { equipment: {}, inventory: createEmptyInventory(), supplies: createEmptyCombatSupplies() },
    stats: { ...createDefaultStats(), hitpoints: { current: 1, max: 99 } },
    startTile: () => partner,
    createController: () => ({ observe: () => {}, decide: () => [] }),
  };
  return new SimulationEngine({
    encounter,
    startPos: user,
    objTypeLoader: createOlmTestObjTypeLoader(),
    mechanics: { infiniteHealth: true, ...mechanics },
    combatSeed: 7,
    partners: [setup],
  });
}

/** Plays to {@link LAST_TICK}, and gives the run back as its recording holds it: a frame a tick, from tick 0. */
function recorded(engine: SimulationEngine, beforeTick: (tick: number) => void = () => {}) {
  const recorder = new ReplayRecorder();
  recorder.startRun(engine.getRunConfig());
  recorder.recordFrame(0, engine.playerPosition, engine.getState(), []);
  while (engine.currentTick < LAST_TICK) {
    beforeTick(engine.currentTick + 1);
    const input = engine.playerPosition;
    engine.advanceTick(input);
    recorder.recordFrame(engine.currentTick, input, engine.getState(), engine.getLastTickEvents());
  }
  const loaded = new ReplayRecorder();
  loaded.load(JSON.parse(JSON.stringify(recorder.exportData())));
  const frames = loaded.getDisplayFrames();
  expect(frames[DIED].state.partners).toMatchObject([{ id: PARTNER, alive: false, diedTick: DIED }]);
  return frames;
}

type Frames = ReturnType<typeof recorded>;

const labels3D = (queue: RenderQueue) => (queue.tileMarkerLabels ?? []).filter(({ text }) => text === LABEL).length;
const names2D = (queue: RenderQueue) =>
  queue.commands.filter((command) => command.kind === 'text2d' && command.text === LABEL).length;

/** The ticks after the death on which each view shows the partner, late in the tick, played through or sought to. */
async function shownIn(frames: Frames, mode: 'live' | 'seek') {
  const shown = { body: [] as number[], label: [] as number[], flat: [] as number[], minimap: [] as number[] };
  const solid = await loadedScene();
  const flat = await loadedScene();
  let runFrame: FrameRequestCallback | undefined;
  vi.spyOn(window, 'requestAnimationFrame').mockImplementation((callback) => {
    runFrame = callback;
    return 1;
  });
  const store = new ReplayFrameStore();
  if (mode === 'seek') store.setHistory(frames);
  const map = (index: number) => (
    <ReplayFrameProvider store={store}>
      <TooltipProvider>
        <ContextMenuProvider>
          <Minimap
            simulationState={frames[index].state}
            hasSpecialAttack
            onRunToggle={() => {}}
            onSpecialAttackToggle={() => {}}
          />
        </ContextMenuProvider>
      </TooltipProvider>
    </ReplayFrameProvider>
  );
  const page = render(map(0));

  const ticks = Array.from({ length: LAST_TICK + 1 - DIED }, (_, index) => DIED + index);
  // Sought to from the end, so that nothing is left over from playing up to it.
  for (const tick of mode === 'live' ? ticks : [...ticks].reverse()) {
    const { state, events } = frames[tick];
    const progress = 0.9;
    const overrides =
      mode === 'live'
        ? { events: [...events] }
        : {
            events: [...events],
            replayHistory: { frames, throughFrameIndex: tick },
            timeline: { timelineKey: 'replay', paused: true, timeMs: (tick + progress) * 600 },
          };
    // The first draw asks for the body, the second has it.
    solid.draw(context(state, progress, overrides));
    await settleGhostLoads();
    const drawn = solid.draw(context(state, progress, overrides));
    if (bodyOf(drawn, PARTNER).length > 0) shown.body.push(tick - DIED);
    if (labels3D(drawn) > 0) shown.label.push(tick - DIED);
    if (names2D(flat.draw(in2D(state, progress, overrides))) > 0) shown.flat.push(tick - DIED);

    if (mode === 'seek') act(() => store.setPreview({ frameIndex: tick, state, events: [...events] }));
    else page.rerender(map(tick));
    act(() => runFrame?.(tick * 600));
    const dots = [...page.container.querySelectorAll<HTMLElement>('[data-minimap-dot="player"]')];
    if (dots.some(({ style }) => style.display !== 'none')) shown.minimap.push(tick - DIED);
  }
  page.unmount();
  solid.scene.dispose();
  flat.scene.dispose();
  for (const list of Object.values(shown)) list.sort((a, b) => a - b);
  return shown;
}

/** 0 to `last`, both included. */
const through = (last: number) => Array.from({ length: last + 1 }, (_, tick) => tick);

describe('a dead partner’s body', () => {
  it('is drawn in every view on just the ticks the Great Olm still attacks it, live and sought to', async () => {
    const encounter = new RisenOlmEncounter(7);
    const engine = fight(encounter, [33, 44], [33, 45], { olmSide: 'east', olmStartPhase: '1', olmSpecials: false });
    encounter['pendingHazardDamage'].push({ targetId: PARTNER, tick: DIED, damage: 99, source: 'OlmDeepBurn' });
    // An auto on every tick, at whoever he sees.
    encounter['performHeadAttack'] = function (this: RisenOlmEncounter, head, inView, ctx, _mechanics, visuals) {
      this['fireStandardAutoAttack'](head, inView, ctx, visuals, 'range');
    };
    const frames = recorded(engine, () => {
      encounter['headActionTimer'] = 1;
      encounter['cycleStep'] = 0;
    });

    const shotAt = frames.flatMap(({ state, events }) => {
      const aims = headLaunchesOf(events).flatMap(({ target }) => (target.kind === 'actor' ? [target.actorId] : []));
      expect(aims.includes('player'), `tick ${state.currentTick}`).toBe(state.currentTick > 0);
      return aims.includes(PARTNER) && state.currentTick >= DIED ? [state.currentTick - DIED] : [];
    });
    // The death's seventh, eighth and ninth ticks: there, there for the last time, and gone.
    expect(shotAt).toEqual(through(8));
    for (const mode of ['live', 'seek'] as const)
      expect(await shownIn(frames, mode), mode).toEqual({ body: shotAt, label: shotAt, flat: shotAt, minimap: shotAt });
  });

  it('goes as every dead player does where the fight says nothing of it, as Yama’s', async () => {
    const engine = fight(new YamaEncounter(), [31, 37], [32, 38], {});
    const frames = recorded(engine, (tick) => {
      const [, who] = engine['players'];
      if (tick === DIED && who.partner) engine['endPartner'](who, who.partner, DIED);
    });
    expect(JSON.stringify(frames.map(({ state }) => state.encounter))).not.toContain('bodyLastTick');
    for (const mode of ['live', 'seek'] as const)
      expect(await shownIn(frames, mode), mode).toEqual({
        body: through(6),
        label: through(6),
        flat: through(2),
        minimap: through(6),
      });
  });
});
