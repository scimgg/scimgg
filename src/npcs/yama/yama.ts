import type { NpcActor } from '../../core/actors/NpcActor';
import type { PlayerActor } from '../../core/actors/PlayerActor';
import type { ActorId, NpcFormulaStats } from '../../core/actors/types';
import type { PrayerReduction } from '../../core/combat/CombatSystem';
import type { DamageValue } from '../../core/combat/damageCalculation';
import { chebyshevDistanceToRect } from '../../core/combat/distance';
import { calculateAccuracy, lookupPrayerMultipliersFromState } from '../../core/combat/formulas';
import { asOneNpcAttack, npcFormulaActor, playerFormulaActor } from '../../core/combat/npcAttackRequest';
import type { NpcAttackRequest } from '../../core/encounters/types';
import type { AttackKind } from '../../core/events/types';
import { createNpcDefinition } from '../../core/npcs';
import { PLAYER_ACTOR_ID } from '../../core/players/playerIds';
import type { WorldState } from '../../core/WorldState';
import { getMonsterFormulaStats } from '../../data/monsterData';
import type { Coordinate, TickNumber } from '../../types/simulation';
import {
  getAttackKindForStyle,
  getYamaBeatInfo,
  nextYamaBeatTick,
  type ResolvedYamaAttackPattern,
  YAMA_NPC_ID,
  YAMA_SIZE,
} from './timing';
import { wretchedDamageBonusPercent } from './wretchedStrength';

export { YAMA_NPC_ID } from './timing';

export type QueuedYamaAttack =
  | { readonly style: 'magic' | 'range'; readonly attackKind: AttackKind }
  | { readonly style: 'melee'; readonly attackKind: AttackKind; readonly struck: readonly ActorId[] };

export type YamaActorState = {
  openingStyle: 'magic' | 'range';
  queuedAttack: QueuedYamaAttack | null;
  windup: {
    readonly style: 'magic' | 'range';
    readonly attackKind: AttackKind;
    readonly releaseTick: number;
  } | null;
  latestAttackKind: AttackKind | 'fireball' | null;
  latestAttackTick: TickNumber | null;
  alternatingAttackCount: number;
  didPlanMelee: boolean;
};

export type YamaAttackMechanics = {
  readonly meleeEnabled: boolean;
  readonly rangedMagicEnabled: boolean;
  /**
   * A practice option, off unless the run asks for it: a beat he would spend on a Shadow Crash
   * (`snap`) queues the alternating magic or ranged attack like any other beat, for a player out of
   * melee range. The encounter sets it only while Shadow Crash itself is off, so the beat never
   * brings both. Not game behavior: in the game those beats are Shadow Crash.
   */
  readonly attackOnShadowCrashBeats?: boolean;
};

export type YamaDefinitionConfig = {
  readonly attackPattern: ResolvedYamaAttackPattern;
  readonly meleeDamage: DamageValue;
  readonly rangedMagicDamage: DamageValue;
  readonly meleePrayerReduction: PrayerReduction;
  readonly rangedMagicPrayerReduction: PrayerReduction;
  readonly wretchedStrength: boolean;
  /** The stream for whether an attack on `targetId` lands. */
  readonly accuracyRandom: (targetId: ActorId) => number;
  readonly getMechanics: () => YamaAttackMechanics;
};

export type CreateYamaActorInput = {
  readonly position: Coordinate;
  readonly hp: number;
  readonly maxHp: number;
  readonly openingStyle: 'magic' | 'range';
  readonly levelOverrides?: Readonly<Partial<NpcFormulaStats['levels']>>;
  readonly defenceDrainFloor?: number;
  readonly attackStrengthDrainFloor?: number;
};

export const YAMA_ACTOR_ID = 'yama';

/** His melee's attack style is Slash (docs/encounters/yama-facts-spec.md); `melee_crush` names its clip and sound. */
const YAMA_MELEE_DEFENCE = 'melee_slash';
const YAMA_MELEE_POISON_VARP = 100;
/** How far from the player he swings at the axe carries (`docs/encounters/yama-facts-spec.md` §6). */
const YAMA_AXE_REACH_FROM_TARGET = 3;

export const yamaDefinition = createNpcDefinition<YamaActorState, YamaDefinitionConfig>({
  id: 'yama',
  move: false,
  tick: ({ actor, config, context }) => {
    const queuedAttack = actor.state.queuedAttack;
    actor.state.queuedAttack = null;
    actor.state.latestAttackKind = null;
    actor.state.latestAttackTick = null;
    if (!actor.alive || !context.world.getPlayer()?.alive) {
      resetYamaAttackState(actor);
      return { environmentalDamages: [] };
    }

    const faced = settleYamaFacing(actor, context.world);
    const npcAttacks: NpcAttackRequest[] = [];
    const windup = actor.state.windup;
    if (windup && context.tick >= windup.releaseTick) {
      actor.state.windup = null;
      npcAttacks.push(
        ...livingPlayers(context.world).map((player) => resolveYamaAttack(actor, windup, player, config)),
      );
    }
    if (!queuedAttack || !faced) return { npcAttacks, environmentalDamages: [] };

    const mechanics = config.getMechanics();
    const enabled = queuedAttack.style === 'melee' ? mechanics.meleeEnabled : mechanics.rangedMagicEnabled;
    if (!enabled) return { npcAttacks, environmentalDamages: [] };

    if (queuedAttack.style === 'melee') {
      const struck = queuedAttack.struck.flatMap((id) => livingPlayer(context.world, id) ?? []);
      if (struck.length === 0) return { npcAttacks, environmentalDamages: [] };
      actor.combat.targetId = struck[0].id;
      npcAttacks.push(
        ...asOneNpcAttack(struck.map((player) => resolveYamaAttack(actor, queuedAttack, player, config))),
      );
    } else {
      actor.state.windup = {
        style: queuedAttack.style,
        attackKind: queuedAttack.attackKind,
        releaseTick: context.tick + 3,
      };
      actor.combat.lastAttackTick = context.tick;
      const others = livingPlayers(context.world).filter((player) => player !== faced);
      context.tickEvents.emit({
        type: 'attack_started',
        sourceId: actor.id,
        targetId: faced.id,
        ...(others.length === 0 ? {} : { alsoTargetIds: others.map(({ id }) => id) }),
        style: queuedAttack.style,
        attackKind: queuedAttack.attackKind,
        impactDelayTicks: 3,
      });
    }
    actor.state.latestAttackKind = queuedAttack.attackKind;
    actor.state.latestAttackTick = context.tick;
    return { npcAttacks, environmentalDamages: [] };
  },
  postTick: ({ actor, config, context }) => {
    if (!actor.alive || !context.world.getPlayer()?.alive) {
      resetYamaAttackState(actor);
      return [];
    }
    actor.state.didPlanMelee = false;
    const mechanics = config.getMechanics();
    const beatInfo = getYamaBeatInfo(context.tick, config.attackPattern);
    if ((!mechanics.meleeEnabled && !mechanics.rangedMagicEnabled) || !beatInfo.isBeat) return [];

    const struck = mechanics.meleeEnabled
      ? planYamaSwing(
          livingPlayers(context.world).map(({ id, position: [x, y] }) => ({ id, tile: [x, y] })),
          actor.combat.targetId,
          [actor.position[0], actor.position[1]],
        )
      : [];
    if (struck.length > 0) {
      actor.state.queuedAttack = { style: 'melee', attackKind: 'melee_crush', struck };
      actor.state.didPlanMelee = true;
    } else if (
      mechanics.rangedMagicEnabled &&
      (beatInfo.fireballBeatKind !== 'snap' || mechanics.attackOnShadowCrashBeats === true)
    ) {
      queueAlternatingAttack(actor.state);
    }
    return [];
  },
  attackTimer: ({ actor, config, context }) => {
    const mechanics = config.getMechanics();
    if (!mechanics.meleeEnabled && !mechanics.rangedMagicEnabled) return null;
    if (actor.combat.targetId === null) return null;
    return {
      nextAttackTick: nextYamaBeatTick(context.tick, config.attackPattern),
      attackSpeed: config.attackPattern.beatIntervalTicks,
    };
  },
  onDefeated: ({ actor }) => resetYamaAttackState(actor),
});

export function createYamaActor(input: CreateYamaActorInput) {
  const baseStats = getMonsterFormulaStats(YAMA_NPC_ID, 'Phase 3');
  if (baseStats === undefined) throw new TypeError('Missing Phase 3 Yama formula stats');
  const formulaStats = input.levelOverrides
    ? { ...baseStats, levels: { ...baseStats.levels, ...input.levelOverrides } }
    : baseStats;
  const actor: NpcActor = {
    id: YAMA_ACTOR_ID,
    kind: 'npc',
    role: 'boss',
    alive: true,
    position: input.position,
    previousPosition: input.position,
    facing: 0,
    size: YAMA_SIZE,
    vitals: { hp: input.hp, maxHp: input.maxHp },
    npcTypeId: YAMA_NPC_ID,
    archetypeId: 'yama',
    history: new Map<TickNumber, Coordinate>(),
    combat: {
      attackSpeed: 1,
      attackRange: 10,
      attackStyle: 'magic',
      nextActionTick: 0,
      // Only whom he faces. Policy: the user as the fight opens, there being no rule for two who land at once.
      targetId: PLAYER_ACTOR_ID,
      lastAttackTick: null,
      animations: { idle: null, walk: null, run: null, attack: null, death: null },
    },
    formulaStats: { ...formulaStats, demonbaneVulnerability: 1.2 },
    defenceDrainFloor: input.defenceDrainFloor,
    attackStrengthDrainFloor: input.attackStrengthDrainFloor,
    // "Uniquely, stat draining effects which reference Yama's maximum stats only consider his normal form.
    // For example, the accursed sceptre special attack can drain stats twice" (/w/Yama § Contract variants,
    // rev 15437789).
    ...(input.levelOverrides === undefined ? {} : { drainReferenceLevels: baseStats.levels }),
  };
  return yamaDefinition.createActor(actor, {
    openingStyle: input.openingStyle,
    queuedAttack: null,
    windup: null,
    latestAttackKind: null,
    latestAttackTick: null,
    alternatingAttackCount: 0,
    didPlanMelee: false,
  });
}

export function getYamaState(actor: NpcActor): YamaActorState | null {
  return yamaDefinition.getState(actor);
}

export function markYamaFireballAttack(actor: NpcActor, tick: number): void {
  const state = yamaDefinition.getState(actor);
  if (!state) return;
  state.latestAttackKind = 'fireball';
  state.latestAttackTick = tick;
}

export function resetYamaAttackState(actor: NpcActor): void {
  const state = yamaDefinition.getState(actor);
  if (!state) return;
  state.queuedAttack = null;
  state.windup = null;
  state.latestAttackKind = null;
  state.latestAttackTick = null;
  state.didPlanMelee = false;
  state.alternatingAttackCount = 0;
}

/**
 * Whether a player on `tile` touches Yama's footprint while he stands on `yamaPosition` (his
 * south-west tile): the reach he swings in.
 */
export function isTileInYamaMeleeRange(
  tile: readonly [number, number],
  yamaPosition: readonly [number, number],
): boolean {
  return chebyshevDistanceToRect(tile[0], tile[1], yamaPosition[0], yamaPosition[1], YAMA_SIZE) <= 1;
}

/**
 * Whom his axe strikes if the moves of a beat's tick leave the living `players` on these tiles: the one he
 * swings at first, whom he turns to, and no one at all when he does not swing. Anyone beside him draws it. He
 * keeps to the one he faces if that one is beside him; it carries to anyone else beside him within reach of them.
 * With two beside him, whom he picks is policy, and the reach comes from phases 1 and 2 (facts spec §6).
 */
export function planYamaSwing(
  players: readonly { readonly id: ActorId; readonly tile: readonly [number, number] }[],
  facedId: ActorId | null,
  yamaPosition: readonly [number, number],
): readonly ActorId[] {
  const beside = players.filter(({ tile }) => isTileInYamaMeleeRange(tile, yamaPosition));
  const target = beside.find(({ id }) => id === facedId) ?? beside.at(0);
  if (target === undefined) return [];
  const [x, y] = target.tile;
  const carriedTo = beside.filter(
    ({ id, tile }) =>
      id !== target.id && chebyshevDistanceToRect(tile[0], tile[1], x, y, 1) <= YAMA_AXE_REACH_FROM_TARGET,
  );
  return [target, ...carriedTo].map(({ id }) => id);
}

/** The player he faces, once he has turned from one who died to the user, whose own death ends the run. */
export function settleYamaFacing(actor: NpcActor, world: Readonly<WorldState>): PlayerActor | null {
  const { targetId } = actor.combat;
  const faced = targetId === null ? null : livingPlayer(world, targetId);
  if (faced) return faced;
  const user = world.getPlayer();
  if (user) actor.combat.targetId = user.id;
  return user;
}

function livingPlayer(world: Readonly<WorldState>, id: ActorId): PlayerActor | null {
  const player = world.getPlayerById(id);
  return player?.alive ? player : null;
}

function livingPlayers(world: Readonly<WorldState>): readonly PlayerActor[] {
  return world.getPlayers().filter(({ alive }) => alive);
}

function queueAlternatingAttack(state: YamaActorState): void {
  const oppositeStyle = state.openingStyle === 'magic' ? 'range' : 'magic';
  const style = state.alternatingAttackCount % 2 === 0 ? state.openingStyle : oppositeStyle;
  state.queuedAttack = { style, attackKind: getAttackKindForStyle(style) };
  state.alternatingAttackCount += 1;
}

function resolveYamaAttack(
  actor: NpcActor,
  attack: Pick<QueuedYamaAttack, 'style' | 'attackKind'>,
  target: PlayerActor,
  config: YamaDefinitionConfig,
): NpcAttackRequest {
  const isMelee = attack.style === 'melee';
  return {
    attackerId: actor.id,
    targetId: target.id,
    style: attack.style,
    attackKind: attack.attackKind,
    ...(isMelee ? { defenceKind: YAMA_MELEE_DEFENCE } : {}),
    rolledDamage: isMelee ? config.meleeDamage : config.rangedMagicDamage,
    damageBonusPercent: config.wretchedStrength
      ? wretchedDamageBonusPercent(actor.vitals.hp, actor.vitals.maxHp)
      : undefined,
    accuracySucceeded: rollAccuracy(actor, attack.style, target, config),
    impactDelayTicks: isMelee ? 1 : 0,
    applyPoison: isMelee ? YAMA_MELEE_POISON_VARP : undefined,
    prayerReduction: isMelee ? config.meleePrayerReduction : config.rangedMagicPrayerReduction,
    prayerCheckAt: isMelee ? 'launch' : 'impact',
    isContinuation: !isMelee,
    // The magic/range release lands the tick it is released, so it is never queued; the melee hit
    // lands a tick later with no captured Yama death between, so it keeps the pre-classification
    // default. Yama's defeat also clears its queued hits outright (`YamaEncounter.onNpcDefeated`).
    sourceDeathPolicy: isMelee ? 'cancel-before-impact' : 'persist',
  };
}

function rollAccuracy(
  actor: NpcActor,
  style: 'melee' | 'magic' | 'range',
  target: PlayerActor,
  config: YamaDefinitionConfig,
): boolean {
  const attacker = npcFormulaActor(actor);
  if (!attacker) throw new TypeError('Yama cannot roll accuracy without formula stats');
  const attackStyle = style === 'melee' ? YAMA_MELEE_DEFENCE : style === 'range' ? 'ranged' : 'magic';
  const accuracy = calculateAccuracy(
    attacker,
    playerFormulaActor(target),
    attackStyle,
    target.equipmentStats,
    lookupPrayerMultipliersFromState(target.activePrayer, target.boostPrayers),
  );
  return config.accuracyRandom(target.id) < accuracy;
}
