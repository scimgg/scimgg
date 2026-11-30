import { ReplayRecorder } from '../../core/ReplayRecorder';
import { SimulationEngine } from '../../core/SimulationEngine';
import { YamaEncounter } from '../../encounters/yamaP3/YamaEncounter';
import { ReplayPresentationStateSchema } from '../../replay/format/presentationFormat';
import { validPresentationSample } from './replayFixtures';

export function recordCapacityFixture(ticks: number, cameraStep = 6): ReplayRecorder {
  const engine = new SimulationEngine({ encounter: new YamaEncounter(), combatSeed: 31, startPos: [29, 34] });
  engine.setMechanicsConfig({ infiniteHealth: true });
  const recorder = new ReplayRecorder();
  recorder.startRun(engine.getRunConfig());
  const presentation = ReplayPresentationStateSchema.parse(validPresentationSample().state);
  const frame = { left: 0, top: 0, width: 1280, height: 720 };
  for (let tick = 0; tick < ticks; tick++) {
    if (tick > 0) engine.advanceTick([29, 34]);
    const state = engine.getState();
    recorder.recordFrame(tick, state.playerPosition, state, engine.getLastTickEvents(), { recordedAtMs: tick * 600 });
    recorder.recordPresentationState(1, tick * 600, {
      ...presentation,
      variants: { ...presentation.variants, activeGamePanelTab: tick % 2 === 0 ? 'inventory' : 'prayer' },
    });
    recorder.recordModifierSample(1, tick * 600, tick % 2, tick % 2);
    for (let point = 0; point < 36; point++) {
      const time = tick * 600 + (point * 1000) / 60;
      const x = 600 + 250 * Math.sin(time / 700);
      const y = 350 + 150 * Math.cos(time / 900);
      recorder.recordCursorSample(x, y, 1, frame, time);
      if (point === 12 || point === 24) recorder.recordCursorClick(x, y, 'ui', 1, frame, time);
      if (point % cameraStep === 0)
        recorder.recordViewportSample(1, time, {
          kind: 'orbit3d',
          pitchDeg: -45,
          yawDeg: 180 + 30 * Math.sin(time / 4000),
          fovScale: 512,
          target: { x: 31.5, y: 37.5, z: 0.9 },
        });
    }
    if (tick % 5 === 0)
      recorder.recordMenuState(1, tick * 600 + 590, {
        entries: [{ action: 'Walk here' }, { action: 'Cancel' }],
        x: 600,
        y: 350,
        scale: 1,
        hoveredIndex: 0,
        submenuParentIndex: -1,
        hoveredSubmenuIndex: -1,
        submenuPosition: null,
      });
    else if (tick % 5 === 1) recorder.recordMenuState(1, tick * 600 + 590, null);
  }
  return recorder;
}
