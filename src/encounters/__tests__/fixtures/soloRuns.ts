import type { NpcActor } from '../../../core/actors/NpcActor';
import type { EncounterEngineRules, NpcAttackRequest } from '../../../core/encounters/types';
import { mulberry32 } from '../../../core/rng';
import { type EngineAction, SimulationEngine } from '../../../core/SimulationEngine';
import { BOOK_OF_THE_DEAD_ITEM_ID } from '../../../core/thralls/thrallData';
import { RUNE } from '../../../data/spellRunes';
import type { PlayerEquipment } from '../../../rs/model/PlayerModelLoader';
import type { RecordedInput } from '../../../test/helpers/runCharacterization';
import { type EncounterScript, ScriptedEncounter, scriptedNpc } from '../../../test/helpers/scriptedEncounter';
import { createEmptyCombatSupplies } from '../../../types/encounterLoadout';
import { createEmptyStats } from '../../../types/equipmentStats';
import { createEmptyInventory } from '../../../types/inventory';
import { createDefaultStats } from '../../../types/playerState';
import { type Coordinate, type MechanicsConfig, PrayerType } from '../../../types/simulation';
import type { SpellbookType } from '../../../types/spellbook';
import { VARDORVIS_SEED_KEY } from '../../../types/vardorvis';
import { createSimulationEngineForNewRun, createSimulationEngineFromRunConfig } from '../../simulationEngineFactory';
import { VERZIK_START_KEY } from '../../verzik/VerzikEncounter';

const START: Coordinate = [31, 25];

const DRAGON_CLAWS = 13652;
const SARADOMIN_GODSWORD = 11806;
const STAFF_OF_THE_DEAD = 11791;
const ZARYTE_CROSSBOW = 26374;
const RUBY_BOLTS = 9242;
const SCYTHE_OF_VITUR = 22325;
const ELYSIAN = 12817;
const RING_OF_RECOIL = 2550;
const AMULET_OF_BLOOD_FURY = 24780;
const PURGING_STAFF = 29594;
const SHARK = 385;
const KARAMBWAN = 3144;
const ROCK_CAKE = 7510;
const SUPER_RESTORE = 3024;
const SARADOMIN_BREW = 6685;
const DIVINE_SUPER_COMBAT = 23685;
const OVERLOAD = 20996;
const STAMINA = 12625;
const ANTI_VENOM_PLUS = 12913;

interface ScriptedRun {
  readonly script: EncounterScript;
  readonly ticks: number;
  readonly equipment: PlayerEquipment;
  readonly inventory: readonly number[];
  readonly spellbook?: SpellbookType;
  readonly ammo?: number;
  readonly runes?: readonly [number, number, number];
  readonly mechanics?: Partial<MechanicsConfig>;
  readonly startHp?: number;
  readonly combatSeed?: number;
  readonly inputs: Readonly<Record<number, RecordedInput>>;
}

const act = (...actions: EngineAction[]): RecordedInput => ({ actions });
const attack: EngineAction = { type: 'attackTarget', targetId: 'boss' };
const use = (inventoryIndex: number, option?: 'guzzle'): EngineAction => ({
  type: 'itemAction',
  inventoryIndex,
  ...(option === undefined ? {} : { option }),
});
const wear = (inventoryIndex: number, itemId: number, slot: keyof PlayerEquipment): EngineAction => ({
  type: 'equipFromInventory',
  inventoryIndex,
  itemId,
  slot,
});
const asDemon = (npc: NpcActor): NpcActor =>
  npc.formulaStats === undefined ? npc : { ...npc, formulaStats: { ...npc.formulaStats, attributes: ['demon'] } };
const pray = (prayer: PrayerType): EngineAction => ({ type: 'protectionPrayer', prayer });

const swing = (overrides: Partial<NpcAttackRequest> = {}): NpcAttackRequest => ({
  attackerId: 'boss',
  targetId: 'player',
  style: 'magic',
  attackKind: 'magic_fire',
  rolledDamage: [0, 30],
  accuracySucceeded: true,
  impactDelayTicks: 0,
  sourceDeathPolicy: 'persist',
  ...overrides,
});

/** Multipliers that read the character, so a wrong one shows in the damage. */
const GEAR_RULES: EncounterEngineRules = {
  outgoingDamageMultiplier: ({ player }) => 1 + player.prayerState.points / 200,
  incomingDamageMultiplier: ({ player }) => (player.vitals.hp > 50 ? 1.25 : 1),
  specialAttacks: { energyCostMultiplier: 0.5, damageMultiplier: 1.5 },
  resolveTargetHitDamage: (hit, { player }) => ({
    kind: 'damage',
    damage: hit.damage + (player.activePrayer === null ? 0 : 1),
  }),
};

export const SCRIPTED: Readonly<Record<string, ScriptedRun>> = {
  'gear, supplies and special attacks': {
    script: { npcs: [scriptedNpc({ id: 'boss', position: [31, 26], size: 3 })], rules: GEAR_RULES },
    ticks: 70,
    equipment: { weapon: DRAGON_CLAWS, amulet: AMULET_OF_BLOOD_FURY },
    inventory: [
      SARADOMIN_GODSWORD,
      ZARYTE_CROSSBOW,
      SHARK,
      KARAMBWAN,
      SUPER_RESTORE,
      SARADOMIN_BREW,
      DIVINE_SUPER_COMBAT,
      ROCK_CAKE,
      OVERLOAD,
      STAMINA,
      SCYTHE_OF_VITUR,
      STAFF_OF_THE_DEAD,
      ELYSIAN,
    ],
    ammo: RUBY_BOLTS,
    // A ruby bolt procs, and costs its own hitpoints.
    combatSeed: 2,
    inputs: {
      1: act({ type: 'offensivePrayer', prayer: PrayerType.Piety }, attack, { type: 'specialAttackToggle' }),
      6: act(use(0), wear(0, SARADOMIN_GODSWORD, 'weapon'), { type: 'specialAttackToggle' }, attack),
      8: act(use(2), use(4), use(3)),
      9: act(attack),
      13: act(wear(1, ZARYTE_CROSSBOW, 'weapon'), attack),
      // Food after the target: the walk goes on, the attack is called off.
      18: act(attack, use(5)),
      20: act(attack),
      26: act(use(6), { type: 'attackStyleChange', index: 1 }, attack),
      30: act(use(7, 'guzzle'), use(7, 'guzzle'), attack),
      31: act(use(7, 'guzzle'), attack),
      34: act(use(8), attack),
      40: act(wear(10, SCYTHE_OF_VITUR, 'weapon'), { type: 'swapInventory', from: 2, to: 9 }, attack),
      46: act({ type: 'dropItem', inventoryIndex: 11 }),
      47: act({ type: 'pickupGroundItem', groundItemId: 'gi-1' }),
      50: { walk: [35, 25], actions: [{ type: 'runToggle' }] },
      55: act({ type: 'runToggle' }, attack),
      62: act({ type: 'unequip', slot: 'weapon' }, attack),
    },
  },
  'prayer timing, lockouts and interrupted movement': {
    script: {
      npcs: [scriptedNpc({ id: 'boss', position: [31, 30] })],
      rules: {
        ...GEAR_RULES,
        playerStunned: ({ tick }) => tick === 24 || tick === 25,
        prayerRestrictions: { protection: { expiresAfterTicks: 6 } },
        npcHitProtectionOverride: ({ launchTick }) => (launchTick === 9 ? { type: 'reduce', value: 0.5 } : null),
      },
      ticks: {
        3: { npcAttacks: () => [swing()] },
        5: { npcAttacks: () => [swing({ impactDelayTicks: 3, prayerCheckAt: 'impact' })] },
        6: {
          npcAttacks: () => [swing({ impactDelayTicks: 2, prayerCheckAt: 'impact-start', damageCap: 'impact-hp' })],
        },
        9: { npcAttacks: () => [swing({ impactDelayTicks: 4, prayerCheckAt: { afterLaunchTicks: 2 } })] },
        12: { hazards: () => [{ baseDamage: [1, 9], attackType: 'magic', source: 'Hazard', accuracy: 0.8 }] },
        14: {
          bandEnd: () => [
            {
              baseDamage: 12,
              attackType: 'magic',
              source: 'Injury',
              disablesProtectionPrayersForTicks: 3,
              applyPoison: 26,
            },
          ],
        },
        18: { npcBand: (ctx) => ctx.bindPlayerMovementUntil(21) },
        22: { npcBand: (ctx) => ctx.forceMovePlayer([34, 27], { sequenceId: 1 }) },
        28: { npcBand: (ctx) => ctx.lockPlayerActionsUntil(30) },
        32: { npcBand: (ctx) => ctx.teleportPlayer([30, 26], 512) },
        34: { postTick: (ctx) => ctx.walkPlayerTo([30, 27]) },
        36: { postTick: (ctx) => ctx.drainPlayerPrayer(200) },
      },
    },
    ticks: 45,
    equipment: { weapon: PURGING_STAFF },
    inventory: [SUPER_RESTORE, SHARK, ANTI_VENOM_PLUS],
    inputs: {
      1: { walk: [31, 27], actions: [pray(PrayerType.ProtectMagic)] },
      // Off and on again inside one tick.
      4: act(pray(PrayerType.ProtectMagic), pray(PrayerType.ProtectMagic)),
      8: act(pray(PrayerType.ProtectRange)),
      11: act(pray(PrayerType.ProtectMagic)),
      15: act(pray(PrayerType.ProtectMagic)),
      17: { walk: [36, 27] },
      19: { walk: [36, 24] },
      23: act(attack),
      24: { walk: [28, 24], actions: [use(1)] },
      27: act(attack),
      29: { walk: [28, 24], actions: [pray(PrayerType.ProtectMagic)] },
      31: { walk: [28, 28] },
      37: act({
        type: 'quickPrayerToggle',
        selections: [PrayerType.ProtectMagic, PrayerType.Piety, PrayerType.RapidHeal],
      }),
      // A dose lets a prayer clicked after it light.
      38: act(use(0), pray(PrayerType.ProtectMagic), { type: 'independentPrayer', prayer: PrayerType.Preserve }),
      40: act(use(2), attack),
    },
  },
  'Redemption, recoil, self-damage and venom': {
    script: {
      npcs: [scriptedNpc({ id: 'boss', position: [31, 26], hp: 60 })],
      ticks: {
        4: { npcAttacks: () => [swing({ rolledDamage: 2, impactDelayTicks: 2, damageCap: 'impact-hp' })] },
        8: {
          npcAttacks: () => [swing({ rolledDamage: 40, attackKind: 'melee_crush', style: 'melee', applyPoison: 2 })],
        },
        12: { hazards: () => [{ baseDamage: 20, attackType: 'typeless', source: 'Slam', dealtById: 'boss' }] },
      },
    },
    ticks: 40,
    startHp: 11,
    equipment: { weapon: ZARYTE_CROSSBOW, ring: RING_OF_RECOIL, shield: ELYSIAN },
    ammo: RUBY_BOLTS,
    inventory: [ROCK_CAKE, SARADOMIN_BREW, SUPER_RESTORE],
    inputs: {
      1: act(attack),
      6: act(use(0, 'guzzle'), pray(PrayerType.Redemption), attack),
      9: act(use(1), attack),
      20: act(use(2), pray(PrayerType.Redemption), attack),
    },
  },
  'Arceuus casts, a thrall and a kill': {
    script: {
      // Demons: the staff casts Dark Demonbane, which the game refuses on anything else.
      npcs: [
        scriptedNpc({ id: 'boss', position: [31, 28], hp: 200 }),
        scriptedNpc({ id: 'add', position: [33, 26], hp: 8, role: 'minion' }),
      ].map(asDemon),
      rules: {
        resolveCreditedTargetHits: true,
        resolveTargetHitDamage: ({ damage, via }) => ({ kind: 'damage', damage: via ? damage + 2 : damage }),
      },
      boss: 'boss',
    },
    ticks: 80,
    mechanics: { doubleDeathCharge: true, autoPrepot: true },
    spellbook: 'arceuus',
    equipment: { weapon: PURGING_STAFF },
    runes: [RUNE.soul, RUNE.blood, RUNE.death],
    inventory: [RUNE.cosmic, RUNE.fire, BOOK_OF_THE_DEAD_ITEM_ID, SUPER_RESTORE],
    inputs: {
      2: act({ type: 'castMarkOfDarkness' }, { type: 'castThrall', spellName: 'Resurrect Greater Ghost' }),
      3: act({ type: 'castDeathCharge' }, { type: 'specialAttackToggle' }, { type: 'attackTarget', targetId: 'add' }),
      14: act(attack),
      30: { walk: [28, 26] },
      33: act(attack),
      50: act({ type: 'castThrall', spellName: 'Resurrect Greater Zombie' }),
    },
  },
  'a manual barrage, then dying on the tick of the kill': {
    script: {
      npcs: [
        scriptedNpc({ id: 'boss', position: [31, 31], hp: 30 }),
        scriptedNpc({ id: 'add', position: [32, 31], hp: 30, role: 'minion' }),
      ],
      ticks: {
        12: { npcAttacks: () => [swing({ rolledDamage: 200, damageCap: 'none', impactDelayTicks: 4 })] },
      },
      boss: 'boss',
    },
    ticks: 30,
    spellbook: 'ancient',
    runes: [RUNE.death, RUNE.blood, RUNE.soul],
    equipment: { weapon: STAFF_OF_THE_DEAD },
    inventory: [],
    inputs: {
      1: act({ type: 'manualCast', spellName: 'Blood Barrage', targetId: 'boss' }),
      7: act(
        { type: 'selectedSpellChange', spellName: 'Blood Barrage' },
        { type: 'attackStyleChange', index: 4 },
        attack,
      ),
    },
  },
};

export function scriptedEngine(run: ScriptedRun): SimulationEngine {
  const inventory = createEmptyInventory();
  for (const [slot, id] of run.inventory.entries()) inventory[slot] = { id };
  const engine = new SimulationEngine({
    encounter: new ScriptedEncounter(run.script),
    startPos: START,
    stats: createDefaultStats(),
    initialInventory: inventory,
    combatSeed: run.combatSeed ?? 0x50_10,
    ...(run.mechanics === undefined ? {} : { mechanics: run.mechanics }),
    ...(run.startHp === undefined ? {} : { startHp: run.startHp }),
  });
  // No item loader here, and a bolt without its item stats never hits.
  engine['lookupItemStats'] = () => createEmptyStats();
  engine.setEquipment(run.equipment);
  engine.setCombatSupplies({
    ...createEmptyCombatSupplies(),
    spellbook: run.spellbook ?? 'standard',
    equippedAmmo: run.ammo === undefined ? null : { id: run.ammo },
    runePouch:
      run.runes === undefined
        ? null
        : { kind: 'standard', slots: [{ id: run.runes[0] }, { id: run.runes[1] }, { id: run.runes[2] }] },
  });
  engine.applyPrepotEffects();
  return engine;
}

// ---- Real fights, played by a seeded hand ----

export const FIGHTS: Readonly<
  Record<
    string,
    {
      readonly start: Coordinate;
      readonly seeds: Record<string, unknown>;
      readonly mechanics: Partial<MechanicsConfig>;
    }
  >
> = {
  yama_p3: {
    start: [31, 37],
    seeds: { encounterSeed: 71, fireballSeed: 72, voidFlareSeed: 73, firstRangeMageType: 'magic' },
    mechanics: {},
  },
  inferno: { start: [30, 32], seeds: { runSeed: 0x1f201 }, mechanics: { infernoStartWave: '61' } },
  vardorvis: { start: [31, 25], seeds: { [VARDORVIS_SEED_KEY]: 5 }, mechanics: {} },
  zulrah: { start: [31, 25], seeds: { encounterSeed: 6 }, mechanics: { infiniteHealth: true } },
  leviathan: { start: [33, 28], seeds: { leviathanSeed: 7 }, mechanics: { infinitePrayer: true } },
  verzik: { start: [32, 24], seeds: {}, mechanics: { [VERZIK_START_KEY]: 'phase-two-combat', infiniteHealth: true } },
};

const KIT = [
  SARADOMIN_GODSWORD,
  SCYTHE_OF_VITUR,
  SHARK,
  SHARK,
  KARAMBWAN,
  SUPER_RESTORE,
  SARADOMIN_BREW,
  DIVINE_SUPER_COMBAT,
  ROCK_CAKE,
  RUNE.cosmic,
  RUNE.fire,
  BOOK_OF_THE_DEAD_ITEM_ID,
];
const WEAPONS: ReadonlySet<number> = new Set([SARADOMIN_GODSWORD, SCYTHE_OF_VITUR, PURGING_STAFF]);

/** The same clicks for the same seed: attacks, walks, prayers, supplies, gear and casts, in any order. */
export function seededHand(seed: number): (tick: number, engine: SimulationEngine) => RecordedInput {
  const random = mulberry32(seed);
  const pick = <T>(values: readonly T[]): T => values[Math.floor(random() * values.length)];
  return (_tick, engine) => {
    const state = engine.getState();
    const actions: EngineAction[] = [];
    const [x, y] = state.playerPosition;
    const step = (): number => Math.floor(random() * 7) - 3;
    const walk: Coordinate | undefined = random() < 0.18 ? [x + step(), y + step()] : undefined;
    if (random() < 0.25)
      actions.push(pray(pick([PrayerType.ProtectMagic, PrayerType.ProtectRange, PrayerType.Redemption])));
    if (random() < 0.08) actions.push({ type: 'offensivePrayer', prayer: pick([PrayerType.Piety, PrayerType.Rigour]) });
    if (random() < 0.04) actions.push({ type: 'independentPrayer', prayer: PrayerType.RapidHeal });
    if (random() < 0.2) {
      const inventoryIndex = Math.floor(random() * KIT.length);
      const item = state.inventory[inventoryIndex];
      if (item && WEAPONS.has(item.id)) actions.push(wear(inventoryIndex, item.id, 'weapon'));
      else if (item?.id === ROCK_CAKE) actions.push(use(inventoryIndex, 'guzzle'));
      else if (item) actions.push(use(inventoryIndex));
    }
    if (random() < 0.06) actions.push({ type: 'specialAttackToggle' });
    if (random() < 0.04) actions.push({ type: 'castMarkOfDarkness' });
    if (random() < 0.04) actions.push({ type: 'castDeathCharge' });
    if (random() < 0.04) actions.push({ type: 'castThrall', spellName: 'Resurrect Greater Ghost' });
    if (random() < 0.03) actions.push({ type: 'runToggle' });
    const targets = state.npcs.filter((npc) => npc.alive && npc.ownerId === undefined);
    if (walk === undefined && targets.length > 0 && random() < 0.6) {
      actions.push({ type: 'attackTarget', targetId: pick(targets).id });
    }
    return { ...(walk === undefined ? {} : { walk }), actions };
  };
}

export function seededFight(kind: string, seed: number): SimulationEngine {
  const fight = FIGHTS[kind];
  const inventory = createEmptyInventory();
  for (const [slot, id] of KIT.entries()) inventory[slot] = { id };
  const recorded = createSimulationEngineForNewRun({
    encounterConfig: { kind, mechanics: fight.mechanics },
    enableIntro: false,
    stats: createDefaultStats(),
    inventory,
    equipment: { weapon: PURGING_STAFF, ring: RING_OF_RECOIL, amulet: AMULET_OF_BLOOD_FURY, shield: ELYSIAN },
    combatSupplies: {
      ...createEmptyCombatSupplies(),
      spellbook: 'arceuus',
      runePouch: { kind: 'standard', slots: [{ id: RUNE.soul }, { id: RUNE.blood }, { id: RUNE.death }] },
    },
    attackStylePerCategory: {},
    combatSeed: seed,
    startPosition: fight.start,
  }).getRunConfig();
  const engine = createSimulationEngineFromRunConfig(
    { ...recorded, encounter: { ...recorded.encounter, seeds: fight.seeds } },
    null,
  );
  if (!engine) throw new Error(`the '${kind}' run could not be built`);
  return engine;
}
