import { describe, expect, it } from 'vitest';
import { JUSTICIAR_SET } from '../../../core/combat/wornDamageReduction';
import type { NpcDefinitionContext } from '../../../core/npcs';
import { SimulationEngine } from '../../../core/SimulationEngine';
import { BASE_YAMA_CONFIG } from '../../../encounters/yamaP3/contractConfig';
import { YamaEncounter } from '../../../encounters/yamaP3/YamaEncounter';
import { DEFAULT_YAMA_ATTACK_PATTERN } from '../timing';
import {
  createYamaActor,
  getYamaState,
  planYamaSwing,
  resetYamaAttackState,
  YAMA_NPC_ID,
  type YamaAttackMechanics,
  yamaDefinition,
} from '../yama';

describe('Yama NPC definition', () => {
  it('owns its opening style and attack lifecycle state', () => {
    const actor = createYamaActor({
      position: [29, 28],
      hp: 833,
      maxHp: 2500,
      openingStyle: 'range',
    });

    expect(actor.npcTypeId).toBe(YAMA_NPC_ID);
    expect(getYamaState(actor)).toMatchObject({
      openingStyle: 'range',
      queuedAttack: null,
      windup: null,
      latestAttackKind: null,
      latestAttackTick: null,
      alternatingAttackCount: 0,
    });
  });

  it('clears transient attack state without replacing actor-owned identity', () => {
    const actor = createYamaActor({
      position: [29, 28],
      hp: 833,
      maxHp: 2500,
      openingStyle: 'magic',
    });
    const state = getYamaState(actor);
    if (!state) throw new TypeError('Expected Yama actor state');
    state.queuedAttack = { style: 'melee', attackKind: 'melee_crush', struck: ['player'] };
    state.windup = { style: 'magic', attackKind: 'magic_fire', releaseTick: 15 };
    state.latestAttackKind = 'melee_crush';
    state.latestAttackTick = 12;
    state.alternatingAttackCount = 4;

    resetYamaAttackState(actor);

    expect(getYamaState(actor)).toMatchObject({
      openingStyle: 'magic',
      queuedAttack: null,
      windup: null,
      latestAttackKind: null,
      latestAttackTick: null,
      alternatingAttackCount: 0,
    });
  });
});

describe('whom his axe strikes', () => {
  const YAMA = [29, 28] as const;
  const swing = (user: [number, number], partner: [number, number], facedId = 'player') =>
    planYamaSwing(
      [
        { id: 'player', tile: user },
        { id: 'partner:1', tile: partner },
      ],
      facedId,
      YAMA,
    );
  const FAR: [number, number] = [31, 36];

  it.each([
    ['no one, with no one beside him', FAR, FAR, 'player', []],
    ['the user, when only they are beside him', [31, 33], FAR, 'player', ['player']],
    ['the user, whoever he was facing', [31, 33], FAR, 'partner:1', ['player']],
    ['the partner, when only they are', FAR, [31, 33], 'player', ['partner:1']],
    ['one at his corner', [28, 27], FAR, 'player', ['player']],
    ['one under him', [31, 30], FAR, 'player', ['player']],
    ['both, first the one he faces', [31, 33], [32, 33], 'player', ['player', 'partner:1']],
    ['both, first the one he faces', [31, 33], [32, 33], 'partner:1', ['partner:1', 'player']],
    ['both on one tile', [31, 33], [31, 33], 'player', ['player', 'partner:1']],
    ['both three tiles apart', [31, 33], [34, 33], 'player', ['player', 'partner:1']],
    ['only the one he faces, four tiles apart', [30, 33], [34, 33], 'player', ['player']],
    ['only the one he faces, four tiles apart', [30, 33], [34, 33], 'partner:1', ['partner:1']],
  ] as const)('is %s', (_who, user, partner, faced, struck) => {
    expect(swing([...user], [...partner], faced)).toEqual(struck);
  });

  it('asks for no particular number of players', () => {
    expect(planYamaSwing([], 'player', YAMA)).toEqual([]);
    expect(planYamaSwing([{ id: 'player', tile: [31, 33] }], 'player', YAMA)).toEqual(['player']);
  });
});

describe('Yama attack timer projection', () => {
  function fixture(mechanics: YamaAttackMechanics = { meleeEnabled: true, rangedMagicEnabled: true }) {
    const actor = createYamaActor({
      position: [29, 28],
      hp: 833,
      maxHp: 2500,
      openingStyle: 'magic',
    });
    const registration = yamaDefinition.register({
      attackPattern: DEFAULT_YAMA_ATTACK_PATTERN,
      meleeDamage: 0,
      rangedMagicDamage: 0,
      meleePrayerReduction: { type: 'reduce', value: 1 },
      rangedMagicPrayerReduction: { type: 'reduce', value: 1 },
      wretchedStrength: false,
      accuracyRandom: () => 0.5,
      getMechanics: () => mechanics,
    });
    return { actor, registration };
  }

  function timerAt(tick: number, mechanics?: YamaAttackMechanics) {
    const { actor, registration } = fixture(mechanics);
    return registration.attackTimer(actor, { tick } as NpcDefinitionContext);
  }

  it.each([
    { tick: 0, nextAttackTick: 4 },
    { tick: 4, nextAttackTick: 11 },
    { tick: 7, nextAttackTick: 11 },
    { tick: 11, nextAttackTick: 18 },
  ])('points at the next beat after tick $tick', ({ tick, nextAttackTick }) => {
    expect(timerAt(tick)).toEqual({ nextAttackTick, attackSpeed: 7 });
  });

  it('reports no timer while both attack mechanics are disabled', () => {
    expect(timerAt(4, { meleeEnabled: false, rangedMagicEnabled: false })).toBeNull();
  });
});

// docs/encounters/yama-facts-spec.md: "Melee is Slash (Yama infobox)", though its clip and sound go by `melee_crush`.
it('meets the slash defence with his melee, for the Justiciar set too', () => {
  const engine = new SimulationEngine({
    encounter: new YamaEncounter(BASE_YAMA_CONFIG, 7),
    startPos: [31, 33],
    combatSeed: 7,
  });
  engine.setMechanicsConfig({
    yamaMelee: true,
    yamaMageRange: false,
    waves: false,
    fireballs: false,
    voidFlares: false,
    infiniteHealth: true,
  });
  const player = engine['worldState'].getPlayer()!;
  player.equipment = JUSTICIAR_SET;
  player.equipmentStats = { ...player.equipmentStats, defenceSlash: 300, defenceCrush: 1500 };
  for (let tick = 0; tick < 200; tick++) engine.advanceTick([31, 33]);
  const hits = engine.getDamageHistory().filter((hit) => hit.targetId === 'player' && hit.attackType === 'melee');
  const landed = hits.filter((hit) => hit.baseDamage > 0);
  expect(landed.length).toBeGreaterThan(3);
  for (const hit of landed) expect(hit.effectiveDamage).toBe(Math.floor(hit.baseDamage * 0.9));
});
