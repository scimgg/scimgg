import { beforeEach, describe, expect, it } from 'vitest';
import { clearResolvedArenaConfigs } from '../../../core/constants';
import { ReplayRecorder } from '../../../core/ReplayRecorder';
import type { SimulationEngine } from '../../../core/SimulationEngine';
import { OLM_HEAD_ACTOR_ID, OLM_LEFT_CLAW_ACTOR_ID } from '../../../npcs/olm/constants';
import { createEmptyCombatSupplies } from '../../../types/encounterLoadout';
import { createEmptyInventory } from '../../../types/inventory';
import { createDefaultStats } from '../../../types/playerState';
import type { MechanicsConfig } from '../../../types/simulation';
import { RAID_SCALE_KEY } from '../../raidScale';
import { createSimulationEngineForNewRun, reconstructReplayPrefix } from '../../simulationEngineFactory';
import { GREAT_OLM_KIND } from '../constants';
import type { GreatOlmEncounter } from '../GreatOlmEncounter';
import { olmHeadRunner } from '../partners/headRunner';
import { createOlmTestObjTypeLoader, olmState, restoreArenaGlobalsAfterEach } from './olmTestHelpers';

/** A raid scale the user chose, which is not the number of players: it sizes Olm and changes no rule about who is there. */

restoreArenaGlobalsAfterEach();
beforeEach(() => clearResolvedArenaConfigs());

const SETUP: Partial<MechanicsConfig> = { infiniteHealth: true, olmStartPhase: '2', olmSide: 'east' };
const at = (scale?: number, setup = SETUP) =>
  scale === undefined ? setup : { ...setup, [RAID_SCALE_KEY]: String(scale) };

function newRun(partners: number, mechanics: Partial<MechanicsConfig>): SimulationEngine {
  return createSimulationEngineForNewRun({
    encounterConfig: { kind: GREAT_OLM_KIND, mechanics },
    objTypeLoader: createOlmTestObjTypeLoader(),
    enableIntro: false,
    stats: createDefaultStats(),
    inventory: createEmptyInventory(),
    equipment: {},
    combatSupplies: createEmptyCombatSupplies(),
    attackStylePerCategory: {},
    combatSeed: 7,
    partners: Array.from({ length: partners }, (_, index) => ({ slot: index + 1, roleId: olmHeadRunner.id })),
  });
}
const encounterOf = (engine: SimulationEngine) => engine['encounter'] as GreatOlmEncounter;
const partOf = (engine: SimulationEngine, id: string) => {
  const part = engine['worldState'].getNpc(id);
  if (part === null || part === undefined) throw new Error(`no '${id}'`);
  return part;
};
const handHp = (engine: SimulationEngine) => partOf(engine, OLM_LEFT_CLAW_ACTOR_ID).vitals.maxHp;
const play = (engine: SimulationEngine, ticks: number, recorder?: ReplayRecorder) => {
  while (engine.currentTick < ticks) {
    const input = engine.playerPosition;
    engine.advanceTick(input);
    recorder?.recordFrame(engine.currentTick, input, engine.getState(), engine.getLastTickEvents());
  }
};

describe('Great Olm at a chosen raid scale', () => {
  it.each([
    { partners: 0, scale: undefined, hand: 600, head: 800, magic: 250, maxHit: 26 },
    { partners: 0, scale: 1, hand: 600, head: 800, magic: 250, maxHit: 26 },
    { partners: 0, scale: 5, hand: 1800, head: 2400, magic: 295, maxHit: 30 },
    { partners: 1, scale: 2, hand: 900, head: 1200, magic: 270, maxHit: 28 },
    { partners: 1, scale: 7, hand: 2400, head: 3200, magic: 300, maxHit: 31 },
    // Fewer than the party is the party's own.
    { partners: 2, scale: 2, hand: 1200, head: 1600, magic: 272, maxHit: 28 },
    // Past his largest is Auto.
    { partners: 0, scale: 8, hand: 600, head: 800, magic: 250, maxHit: 26 },
  ])('$partners partners at $scale: his health, levels and hits', ({ partners, scale, hand, head, magic, maxHit }) => {
    const engine = newRun(partners, at(scale));
    expect(handHp(engine)).toBe(hand);
    expect(partOf(engine, OLM_HEAD_ACTOR_ID).vitals).toEqual({ hp: head, maxHp: head });
    expect(partOf(engine, OLM_HEAD_ACTOR_ID).formulaStats?.levels.magic).toBe(magic);
    expect(encounterOf(engine)['autoMaxHit'](1)).toBe(maxHit);
  });

  it.each([
    { scale: 1, damage: 30 },
    { scale: 5, damage: 90 },
    { scale: 7, damage: 120 },
  ])('clenches at $damage damage at scale $scale', ({ scale, damage }) => {
    for (const [effectiveDamage, state] of [
      [damage - 1, 'active'],
      [damage, 'clenched'],
    ] as const) {
      const engine = newRun(0, at(scale, { ...SETUP, olmAttacks: false }));
      const encounter = encounterOf(engine);
      encounter.onPlayerAttackResolved(
        {
          ...{ tick: 0, sourceId: 'player', targetId: OLM_LEFT_CLAW_ACTOR_ID, attackType: 'melee' },
          ...{ baseDamage: effectiveDamage, effectiveDamage, hpBefore: 600, hpAfter: 500 },
        },
        {} as never,
      );
      encounter['headActionTimer'] = 1;
      encounter['cycleStep'] = 1;
      play(engine, 1);
      expect(olmState(engine).leftClaw.state).toBe(state);
    }
  });

  it('sizes the phase chips and every later phase', () => {
    const engine = newRun(0, at(5));
    play(engine, 2);
    engine.applyBossHpPreset(400, 'head');
    expect(partOf(engine, OLM_HEAD_ACTOR_ID).vitals).toEqual({ hp: 1200, maxHp: 2400 });
    engine.applyBossHpPreset(800, '3');
    expect(handHp(engine)).toBe(1800);
  });

  it('treats a lone player as alone, whatever the scale', () => {
    const turnsWith = (engine: SimulationEngine) => {
      const encounter = encounterOf(engine);
      // Level with the centre row, both hands hit: the one tie a team breaks by the damage and a lone player does not.
      const player = engine['worldState'].getPlayer();
      if (player === null) throw new Error('no player');
      player.position = [33, 44];
      player.previousPosition = player.position;
      Object.assign(encounter, { headActionTimer: 1, cycleStep: 3, headDirection: 'LEFT' });
      encounter['handDamage'] = { left: 90, right: 10 };
      play(engine, 1);
      return olmState(engine).headDirection;
    };
    // A team's would stay on the hand that took more.
    for (const scale of [undefined, 5]) expect(turnsWith(newRun(0, at(scale)))).toBe('RIGHT');

    const lone = newRun(0, at(5));
    play(lone, 60);
    expect(olmState(lone)).not.toHaveProperty('partners');
    expect(olmState(lone)).not.toHaveProperty('portalPairs');
    const duo = newRun(1, at(7));
    expect(olmState(duo).partners).toHaveLength(1);
  });

  it('plays the same fight for a lone player at any scale until damage tells them apart', () => {
    const heads = (scale?: number) => {
      const engine = newRun(0, at(scale));
      const seen: unknown[] = [];
      engine.reset(undefined, {
        ...engine.getRunConfig(),
        encounter: { kind: GREAT_OLM_KIND, seeds: { encounterSeed: 11 } },
      });
      while (engine.currentTick < 150) {
        play(engine, engine.currentTick + 1);
        const { headDirection, cycleStep, lightningBolts, portals } = olmState(engine);
        seen.push({ headDirection, cycleStep, lightningBolts, portals });
      }
      return seen;
    };
    expect(heads(5)).toEqual(heads());
  });
});

describe('when a raid scale takes hold', () => {
  it('is at once before the first tick, and at the restart after it', () => {
    const engine = newRun(0, at());
    engine.setMechanicsConfig(at(5));
    expect(handHp(engine)).toBe(1800);
    engine.setMechanicsConfig(at());
    expect(handHp(engine)).toBe(600);
    play(engine, 3);
    engine.setMechanicsConfig(at(3));
    engine.applyBossHpPreset(800, '2');
    expect(handHp(engine)).toBe(600);
    expect(engine.getOpeningMechanicsConfig()[RAID_SCALE_KEY]).toBeUndefined();
    engine.reset();
    expect(handHp(engine)).toBe(1200);
    expect(engine.getOpeningMechanicsConfig()[RAID_SCALE_KEY]).toBe('3');
  });

  it.each([
    { name: 'a custom one', partners: 0, opened: 5, edited: 5, hand: 1800 },
    { name: 'a duo’s', partners: 1, opened: 7, edited: 7, hand: 2400 },
    { name: 'one put back to Auto before the first tick', partners: 0, opened: 5, edited: undefined, hand: 600 },
  ])('is kept by a takeover, over the viewer’s own: $name', ({ partners, opened, edited, hand }) => {
    const engine = newRun(partners, at(opened));
    const recorder = new ReplayRecorder();
    recorder.startRun(engine.getRunConfig());
    recorder.recordFrame(0, engine.playerPosition, engine.getState(), []);
    engine.setMechanicsConfig(at(edited));
    play(engine, 60, recorder);
    // A choice for the next run, which the recorded one does not take up.
    engine.setMechanicsConfig(at(3));
    play(engine, 120, recorder);

    const loaded = new ReplayRecorder();
    loaded.load(JSON.parse(JSON.stringify(recorder.exportData())) as ReturnType<ReplayRecorder['exportData']>);
    const runConfig = loaded.getRunConfig();
    if (runConfig === null) throw new Error('the run was recorded without its configuration');
    const frames = loaded.getReconstructionFrames();
    // Before the choice made for the next run, and after it.
    for (const tick of [40, 90]) {
      const rebuilt = reconstructReplayPrefix(runConfig, frames, tick, createOlmTestObjTypeLoader());
      if (rebuilt === null) throw new Error(`tick ${tick} could not be taken over`);
      rebuilt.releaseReplayTakeoverLimits();
      // As the app does on taking over: the floor in force is still the recorded fight's, at its end.
      rebuilt.reapplyArenaConfig();
      rebuilt.setMechanicsConfig(at(6));
      expect(handHp(rebuilt)).toBe(hand);
      play(rebuilt, 120);
      expect(rebuilt.getState().npcs).toEqual(engine.getState().npcs);
      expect(olmState(rebuilt)).toEqual(olmState(engine));
      // The next run is the viewer's own.
      rebuilt.reset();
      expect(handHp(rebuilt)).toBe(2100);
    }
    const untouched = reconstructReplayPrefix(runConfig, frames, 0, createOlmTestObjTypeLoader());
    untouched?.setMechanicsConfig(at(6));
    expect(untouched && handHp(untouched)).toBe(300 * (opened + 1));
  });
});
