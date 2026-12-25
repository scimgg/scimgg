import { isNpcBound, type NpcActor } from '../../core/actors/NpcActor';
import type { NpcFormulaStats } from '../../core/actors/types';
import { PLAYER_ACTOR_ID, type TargetHitParams, type TargetHitResolution } from '../../core/combat/CombatSystem';
import { chebyshevDistanceToRect } from '../../core/combat/chebyshevDistance';
import { resolveDamage } from '../../core/combat/damageCalculation';
import { resolveAttackRequest } from '../../core/combat/npcAttackRequest';
import { applyNpcHealing } from '../../core/combat/npcHealing';
import { getMeleeWeaponPoisonSeverity } from '../../core/combat/player/weaponPoison';
import { isWalkableTile } from '../../core/constants';
import { chebyshevDistance, exactBearing } from '../../core/coordinates';
import type {
  EncounterContext,
  EncounterEngineContext,
  EncounterPlayerAttackContext,
  EncounterPlayerAttackHitRoll,
  EncounterPlayerAttackStartedInfo,
  EnvironmentalDamage,
  NpcMovementRequest,
} from '../../core/encounters/types';
import { emitEncounterVisual, type NpcProjectileCue, type NpcVisualTarget } from '../../core/events/encounterVisual';
import { queuedDeathAnimationTick } from '../../core/npcDeath';
import { canNpcTakeStep, isArenaFootprintWalkable } from '../../core/npcMovementCollision';
import { createNpcStepOccupancyPredicate, npcFootprintsOverlap } from '../../core/npcOccupancy';
import { findNpcTileRoute } from '../../core/npcRouteFinding';
import { createNpcDefinition } from '../../core/npcs';
import { getEquipmentCombatBaseId } from '../../data/equipmentCombatFamilies';
import { actorVisualTarget, npcProjectileSource } from '../../npcs/projectileCue';
import { beginAddExit, createVerzikNpc, VERZIK_ADD_STATS } from '../../npcs/verzik/actors';
import { type Coordinate, PrayerType } from '../../types/simulation';
import {
  SOLO_HP,
  VERZIK_ACTOR_ID,
  VERZIK_ATHANATOS_NPC_ID,
  VERZIK_BOUNCE_PLAYER_SEQ_ID,
  VERZIK_BOUNCE_WINDUP_DELAY_CYCLES,
  VERZIK_DEFENCE_DRAIN_MESSAGE,
  VERZIK_FOOTPRINT,
  VERZIK_IMPACT_AUDIO_EVENT,
  VERZIK_MATOMENOS_ABSORB_SEQ_ID,
  VERZIK_MATOMENOS_NPC_ID,
  VERZIK_MATOMENOS_SPAWN,
  VERZIK_PHASE_TWO_CENTER,
  VERZIK_PHASE_TWO_NPC_ID,
  VERZIK_PHASE_TWO_SEQS,
  VERZIK_PHASE_TWO_SPOTS,
  VERZIK_URNBOMB_IMPACT_ID,
  VERZIK_URNBOMB_PROJECTILE_ID,
} from './constants';
import { emitVerzikCue, emitVerzikDialogue, faceTile } from './cues';
import { emitVerzikMistake } from './mistakes';

const ATTACK_INTERVAL = 4;
const ATTACKS_BETWEEN_PURPLE = 20;
// Every eligible turn, the opening included. A pooled calibration, not a recovered rule: 81/223 first
// eligible Normal Mode turns cast it on Blert.io, 66/197 without the dominant solo player, and solo
// players differ (facts spec, Lightning and Nylocas).
const PURPLE_CAST_CHANCE = 1 / 3;
const RED_HP_FRACTION = 0.35;
export const PHASE_TWO_REDS_HP = Math.floor(SOLO_HP * RED_HP_FRACTION);
const RED_INTERVAL = 44;
// I:t200–211 heals on summon +10 and takes damage again at +11.
const RED_HEALING_END_OFFSET = 11;
const RED_ABSORB_DELAY = 40;
const RED_DEATH_RETENTION = 2;
// C:t232–272 records 146 damage followed by a 4 heal from one red. Use the
// three-player HP scale for the solo model, as with Verzik herself.
const RED_HP = 150;
const RED_WANDER_RADIUS = 3;
const BLOOD_SOURCE = 'Verzik blood spell';
const URNBOMB_SOURCE = 'Verzik urnbomb';
const PURPLE_ID = 'verzik-athanatos';
// Normal-mode Athanatos has 180 HP before team scaling. Use the three-player
// 75% scale for solo, as for Verzik. See the facts spec's Athanatos health section.
const ATHANATOS_HP = 135;
const INSULATED_BOOTS = 7159;
const SOLO_LIGHTNING_DAMAGE: [number, number] = [10, 14];
const ABYSSAL_TENTACLE = 12006;
const NOXIOUS_HALBERD = 29796;
const SERPENTINE_HELM = 12931;
const TOXIC_BLOWPIPE = 12926;
// Charged; the uncharged staff (12902) carries no venom.
const TOXIC_STAFF_OF_THE_DEAD = 12904;
// Charged only: the uncharged forms (12900, 22294, 12902) cast nothing or carry no venom.
const VENOMOUS_MAGIC_WEAPONS: ReadonlySet<number> = new Set([
  12899, // Trident of the swamp
  22292, // Trident of the swamp (e)
  TOXIC_STAFF_OF_THE_DEAD,
]);
const BOUNCE_DIRECTIONS: readonly Coordinate[] = [
  [0, -1],
  [-1, -1],
  [-1, 0],
  [-1, 1],
  [0, 1],
  [1, 1],
  [1, 0],
  [1, -1],
];
const PHASE_TWO_STATS: NpcFormulaStats = {
  levels: { attack: 400, strength: 400, defence: 200, ranged: 400, magic: 400 },
  offensive: { atk: 0, str: 0, magic: 80, magicStr: 80, ranged: 80, rangedStr: 80 },
  defensive: { stab: 100, slash: 60, crush: 100, magic: 70, rangedLight: 250, rangedStandard: 250, rangedHeavy: 250 },
  magicDefenceUsesDefenceLevel: true,
  poisonResistance: 100,
};
// Normal Mode Verzik's Matomenos (8385), not the Maiden variant's levels of 100:
// https://oldschool.runescape.wiki/w/Nylocas_Matomenos?oldid=15434131, version "Normal Mode Verzik".
const MATOMENOS_STATS: NpcFormulaStats = {
  ...VERZIK_ADD_STATS,
  levels: { attack: 1, strength: 1, defence: 50, ranged: 1, magic: 50 },
  elementalWeakness: { element: 'fire', percent: 15 },
};
const ATHANATOS_STATS: NpcFormulaStats = {
  ...VERZIK_ADD_STATS,
  levels: { ...VERZIK_ADD_STATS.levels, defence: 50, magic: 50 },
  elementalWeakness: { element: 'fire', percent: 15 },
  poisonResistance: 100,
};

export function phaseTwoProjectileImpactTicks(target: Coordinate): number {
  const distance = chebyshevDistance(VERZIK_PHASE_TWO_CENTER, target);
  return Math.floor((2 * Math.max(3, distance)) / 3);
}

type Hazard = {
  readonly kind: 'urnbomb' | 'bounce' | 'lightning' | 'purple' | 'blood';
  readonly tile: Coordinate;
  readonly tick: number;
  readonly checkedPrayer?: PrayerType | null;
  readonly damage?: number;
  hpCap?: number;
};

function nyloTransfer(from: NpcActor, boss: NpcActor, kind: 'heal' | 'poisonTransfer'): NpcProjectileCue {
  const red = from.npcTypeId === VERZIK_MATOMENOS_NPC_ID;
  return {
    spotAnimId: VERZIK_PHASE_TWO_SPOTS[kind],
    // Matomenos transfers launch from the center of the southwest tile, e.g. A:t192.
    sourcePosition: red ? [from.position[0] + 0.5, from.position[1] + 0.5] : npcProjectileSource(from),
    target: actorVisualTarget(boss),
    startDelayCycles: red ? 0 : 2,
    endDelayCycles: red ? 30 : 22,
    startHeight: 20,
    endHeight: 280,
    slope: red ? 8 : 2,
    startOffset: 0,
  };
}

/**
 * Launches a heal or poison transfer from `from` to Verzik. verzik-normal.txt t2306, t2310 and t2495
 * play its area sounds on the projectile's source tile: Athanatos's centre, the Matomenos's southwest tile.
 */
function emitNyloTransfer(
  from: NpcActor,
  boss: NpcActor,
  kind: 'heal' | 'poisonTransfer',
  ctx: EncounterContext,
): void {
  const projectile = nyloTransfer(from, boss, kind);
  emitEncounterVisual(ctx.tickEvents, { animations: [], graphics: [], projectiles: [projectile] });
  const [x, y] = projectile.sourcePosition;
  const impact =
    kind === 'poisonTransfer' ? kind : from.npcTypeId === VERZIK_MATOMENOS_NPC_ID ? 'matomenosHeal' : 'athanatosHeal';
  ctx.tickEvents.emit({ type: VERZIK_IMPACT_AUDIO_EVENT, impact, position: [Math.floor(x), Math.floor(y)] });
}

export function createPhaseTwoBoss(spawnTick?: number): NpcActor {
  const base = createVerzikNpc({
    id: VERZIK_ACTOR_ID,
    npcTypeId: VERZIK_PHASE_TWO_NPC_ID,
    position: VERZIK_FOOTPRINT.position,
    size: VERZIK_FOOTPRINT.size,
    hp: SOLO_HP,
    tick: spawnTick,
  });
  const boss: NpcActor = {
    ...base,
    archetypeId: 'Verzik Vitur',
    role: 'boss',
    alwaysShowHealthBar: true,
    defenceDrainFloor: PHASE_TWO_STATS.levels.defence,
    formulaStats: structuredClone(PHASE_TWO_STATS),
    combat: {
      ...base.combat,
      attackSpeed: ATTACK_INTERVAL,
      attackStyle: 'range',
      nextActionTick: (spawnTick ?? 0) + 3,
      animations: { ...base.combat.animations, death: VERZIK_PHASE_TWO_SEQS.death },
    },
  };
  return phaseTwoBossDefinition.createActor(boss, {});
}

export const phaseTwoBossDefinition = createNpcDefinition<Record<string, never>, PhaseTwoCombat>({
  id: VERZIK_ACTOR_ID,
  attackTimer: ({ actor, config }) => config.attackTimer(actor),
});

function playUrnbombCue(boss: NpcActor, ctx: EncounterContext, impactTicks: number): void {
  const target = { kind: 'tile' as const, position: ctx.playerPos };
  const sourcePosition = npcProjectileSource(boss);
  // A:t16 faces the pre-move tile. A:t92 needs the truncated bearing to match the recorded turn.
  faceTile(boss, target.position);
  const arrivalCycles = impactTicks * 30;
  emitEncounterVisual(ctx.tickEvents, {
    animations: [{ actorId: boss.id, clipId: 'urnbomb', delayCycles: 0 }],
    projectiles: [
      {
        spotAnimId: VERZIK_URNBOMB_PROJECTILE_ID,
        sourcePosition,
        target,
        startDelayCycles: 21,
        endDelayCycles: arrivalCycles,
        startHeight: 280,
        endHeight: 0,
        slope: 12,
        startOffset: 128,
      },
    ],
    graphics: [{ spotAnimId: VERZIK_URNBOMB_IMPACT_ID, target, delayCycles: arrivalCycles, height: 0 }],
  });
}

export class PhaseTwoCombat {
  private urnTurns = 0;
  private attacksUntilPurple = 0;
  private poisonMarkedTick: number | null = null;
  private poisonTransferTick: number | null = null;
  private belowRedThresholdAtStart = false;
  private nextRed: number | null = null;
  private redId: string | null = null;
  private redDestination: Coordinate | null = null;
  private redExitAnimationAt: number | null = null;
  private absorptionUntil = 0;
  private stunUntil = 0;
  private bloodHealing = 0;
  private hazards: Hazard[] = [];
  private ateUrnbomb = false;

  get redsStarted(): boolean {
    return this.nextRed !== null;
  }

  attackTimer(boss: NpcActor) {
    if (!boss.alive) return null;
    const { nextActionTick, attackSpeed } = boss.combat;
    // A:t192–196 reserves the slot before repeat Reds for absorption.
    const nextAttackTick = this.nextRed === nextActionTick + ATTACK_INTERVAL ? this.nextRed : nextActionTick;
    return { nextAttackTick, attackSpeed };
  }

  reset(): void {
    this.urnTurns = 0;
    this.attacksUntilPurple = 0;
    this.poisonMarkedTick = null;
    this.poisonTransferTick = null;
    this.belowRedThresholdAtStart = false;
    this.nextRed = null;
    this.redId = null;
    this.redDestination = null;
    this.redExitAnimationAt = null;
    this.absorptionUntil = 0;
    this.stunUntil = 0;
    this.bloodHealing = 0;
    this.hazards = [];
    this.ateUrnbomb = false;
  }

  resolveTargetHit(hit: TargetHitParams, ctx: EncounterEngineContext): TargetHitResolution | undefined {
    if (hit.target.id === VERZIK_ACTOR_ID) {
      if (ctx.tick < this.absorptionUntil) return { kind: 'heal', amount: hit.damage };
      return {
        kind: 'damage',
        damage: hit.damage,
        blockStatDrains: true,
        defenceDrainBlockedMessage: VERZIK_DEFENCE_DRAIN_MESSAGE,
      };
    }
    if (hit.target.id === PURPLE_ID) {
      // Direct splats range from 1 to 12 in A–P. This one-fifth reduction
      // models the Wiki's reduced damage while the raw-roll mapping is open.
      return { kind: 'damage', damage: hit.damage > 0 ? Math.max(1, Math.floor(hit.damage / 5)) : 0 };
    }
  }

  onAddDefeated(id: string): void {
    if (id !== PURPLE_ID) return;
    this.poisonMarkedTick = null;
    this.poisonTransferTick = null;
    this.attacksUntilPurple = 0;
  }

  onPlayerAttackStarted(info: EncounterPlayerAttackStartedInfo, ctx: EncounterPlayerAttackContext): void {
    if (info.targetId !== PURPLE_ID || info.sourceId !== PLAYER_ACTOR_ID) return;
    const purple = ctx.world.getNpc(PURPLE_ID);
    const player = ctx.world.getPlayer();
    if (!purple?.alive || purple.untargetable || !player) return;
    const { weapon, head } = player.equipment;
    const baseWeapon = weapon === undefined ? undefined : getEquipmentCombatBaseId(weapon);
    const serpentine = head !== undefined && getEquipmentCombatBaseId(head) === SERPENTINE_HELM;
    // C:t67–75 marks on the first accurate tentacle swing, and F:t124 shows a halberd mark.
    // Any accurate hit of the launch can carry the poison, such as the second stab of a missed DDS special.
    // The charged Toxic staff of the dead envenoms with its melee attack too
    // (https://oldschool.runescape.wiki/w/Toxic_staff_of_the_dead?oldid=15421763); like the spells,
    // marking on an accurate hit is a simulator choice.
    const poisons = ({ attackType, accurate }: Omit<EncounterPlayerAttackHitRoll, 'rolledDamage'>) =>
      accurate &&
      (serpentine ||
        (attackType === 'melee' &&
          (baseWeapon === ABYSSAL_TENTACLE ||
            baseWeapon === NOXIOUS_HALBERD ||
            baseWeapon === TOXIC_STAFF_OF_THE_DEAD ||
            getMeleeWeaponPoisonSeverity(weapon) !== undefined)) ||
        (attackType === 'range' && baseWeapon === TOXIC_BLOWPIPE) ||
        // A simulator choice: the Wiki names poison- and venom-capable weapons, not when they mark.
        (attackType === 'magic' && baseWeapon !== undefined && VENOMOUS_MAGIC_WEAPONS.has(baseWeapon)));
    // A Smoke spell marks only when its own launch roll carries the poison, which needs a damaging hit
    // to land; the Wiki gives Smoke's poison as another way to kill the Athanatos.
    const smokePoison = info.attackType === 'magic' && info.accurate && info.rolledDamage > 0 && info.carriesPoison;
    if (!smokePoison && ![info, ...(info.additionalHits ?? [])].some(poisons)) return;

    // M:t38/40 shows the aura on the launch tick, two ticks before the dart splat.
    this.poisonMarkedTick ??= info.tick;
    emitEncounterVisual(ctx.tickEvents, {
      animations: [],
      projectiles: [],
      graphics: [
        {
          spotAnimId: VERZIK_PHASE_TWO_SPOTS.poisonAura,
          target: { kind: 'attached', actorId: purple.id },
          delayCycles: 0,
          height: 64,
        },
      ],
    });
  }

  isPlayerStunned(tick: number): boolean {
    return tick < this.stunUntil;
  }

  moveMatomenos(red: NpcActor, ctx: EncounterContext): NpcMovementRequest[] {
    const boss = ctx.world.getNpc(VERZIK_ACTOR_ID);
    const age = ctx.tick - (red.spawnTick ?? ctx.tick);
    const roll = ctx.rollCombat;
    if (!boss?.alive || !roll || age < 3 || age >= RED_ABSORB_DELAY || isNpcBound(red, ctx.tick)) return [];
    const canOccupy = (position: Coordinate, size: number) =>
      chebyshevDistance(position, VERZIK_MATOMENOS_SPAWN) <= RED_WANDER_RADIUS &&
      isArenaFootprintWalkable(position, size) &&
      !npcFootprintsOverlap({ position, size }, boss);
    if (!this.redDestination) {
      // Capture paths stay within three tiles of home and walk in short bursts from age +3.
      // Choose a new destination at roughly the observed idle interval. See the facts spec.
      if (roll() >= 1 / 8) return [];
      const candidates: Coordinate[] = [];
      for (let dx = -RED_WANDER_RADIUS; dx <= RED_WANDER_RADIUS; dx++) {
        for (let dy = -RED_WANDER_RADIUS; dy <= RED_WANDER_RADIUS; dy++) {
          const tile: Coordinate = [VERZIK_MATOMENOS_SPAWN[0] + dx, VERZIK_MATOMENOS_SPAWN[1] + dy];
          if (chebyshevDistance(tile, red.position) > 0 && canOccupy(tile, red.size)) candidates.push(tile);
        }
      }
      this.redDestination = candidates[Math.floor(roll() * candidates.length)] ?? null;
      if (!this.redDestination) return [];
    }
    const route = findNpcTileRoute({
      source: red.position,
      destination: this.redDestination,
      size: red.size,
      canOccupy,
      canStep: createNpcStepOccupancyPredicate(ctx.world.occupancy),
    });
    const step = route.kind === 'exact' ? route.steps[0] : undefined;
    if (route.kind !== 'exact' || route.steps.length <= 1) this.redDestination = null;
    return step ? [{ npcId: red.id, path: [step] }] : [];
  }

  processNpcTick(
    boss: NpcActor,
    ctx: EncounterContext,
    { castsPurple, summonCombatNylo }: { castsPurple: boolean; summonCombatNylo: () => void },
  ): void {
    if (ctx.tick < boss.combat.nextActionTick) return;
    const player = ctx.world.getPlayer();
    const roll = ctx.rollCombat;
    if (!player?.alive || !roll) return;
    boss.combat.nextActionTick = ctx.tick + ATTACK_INTERVAL;

    // All captured repeats have an empty slot four ticks before their windup.
    // It coincides with the first Matomenos absorption tick (A:t192/196).
    if (this.nextRed === ctx.tick + ATTACK_INTERVAL) return;

    if ((this.nextRed === null && this.belowRedThresholdAtStart) || this.nextRed === ctx.tick) {
      this.nextRed = ctx.tick + RED_INTERVAL;
      this.redDestination = null;
      this.absorptionUntil = ctx.tick + RED_HEALING_END_OFFSET;
      boss.combat.nextActionTick = ctx.tick + 12;
      this.redId = `verzik-matomenos-${ctx.tick}`;
      const red = createVerzikNpc({
        id: this.redId,
        npcTypeId: VERZIK_MATOMENOS_NPC_ID,
        position: VERZIK_MATOMENOS_SPAWN,
        size: 2,
        hp: RED_HP,
        tick: ctx.tick,
      });
      ctx.spawnNpc({
        ...red,
        archetypeId: 'Nylocas Matomenos',
        role: 'minion',
        deathPolicy: 'queued',
        formulaStats: structuredClone(MATOMENOS_STATS),
        combat: {
          ...red.combat,
          animations: { ...red.combat.animations, death: VERZIK_MATOMENOS_ABSORB_SEQ_ID },
        },
      });
      emitVerzikCue(ctx, boss, 'reds');
      return;
    }

    const impactTicks = phaseTwoProjectileImpactTicks(ctx.playerPos);
    const reach = chebyshevDistanceToRect(...ctx.playerPos, ...boss.position, boss.size);
    if (reach <= 1) {
      // N:t132 shows an overhead on the underneath stomp windup.
      if (reach === 0) emitVerzikDialogue(ctx.tickEvents, boss.id, "There's nothing for you there!");
      // The windup already discards a walk on A:t20 and E:t44. Impact extends the stun.
      this.stunUntil = ctx.tick + 1;
      this.recordAttack(boss, ctx.tick);
      faceTile(boss, ctx.playerPos);
      const attack = resolveAttackRequest({
        attacker: boss,
        target: player,
        random: roll,
        plan: {
          formulaStyle: 'melee_crush',
          damageType: 'melee',
          attackKind: 'melee_crush',
          maxHit: reach === 0 ? 82 : 45,
          // Wiki Phase 2 strategy: the underneath stomp connects through any defence roll.
          alwaysHits: reach === 0,
          impactDelayTicks: 1,
          sourceDeathPolicy: 'cancel-before-impact',
        },
      });
      this.hazards.push({
        kind: 'bounce',
        tile: ctx.playerPos,
        tick: ctx.tick + 1,
        damage: attack?.accuracySucceeded && typeof attack.rolledDamage === 'number' ? attack.rolledDamage : 0,
      });
      // All 77 recorded roars are ten cycles after the cache frame's native offset.
      emitVerzikCue(ctx, boss, 'bounce', { delayCycles: VERZIK_BOUNCE_WINDUP_DELAY_CYCLES });
      return;
    }

    if (
      castsPurple &&
      this.nextRed === null &&
      this.attacksUntilPurple === 0 &&
      // A corpse left by a direct kill does not hold the next cast back (onAddDefeated).
      !ctx.world.getNpc(PURPLE_ID)?.alive &&
      roll() < PURPLE_CAST_CHANCE
    ) {
      summonCombatNylo();
      // A:t28 lands at +9 from five tiles. All fourteen casts from three or four tiles land at +6.
      const purpleFlight = 3 * impactTicks;
      this.hazards.push({ kind: 'purple', tile: ctx.playerPos, tick: ctx.tick + purpleFlight });
      this.cast(boss, ctx, VERZIK_PHASE_TWO_SPOTS.purple, purpleFlight, 5, 0, 64, false, {
        spotAnimId: VERZIK_PHASE_TWO_SPOTS.purpleImpact,
        height: 0,
      });
      // C:t52–136 and the public solo replays show at least twenty intervening attacks.
      this.attacksUntilPurple = ATTACKS_BETWEEN_PURPLE;
      return;
    }

    // Mod Ash's Phase 2.5 rate matches the 184 blood casts in 246 projectile turns in A–P.
    // https://oldschool.runescape.wiki/w/Theatre_of_Blood/Strategies#Phase_2.5
    if (this.nextRed !== null && roll() < 0.75) {
      // J:t140–142 plays the normal projectile but schedules the magic splash
      // on a miss. Use the shared NPC magic accuracy roll at windup.
      const attack = resolveAttackRequest({
        attacker: boss,
        target: player,
        random: roll,
        plan: {
          formulaStyle: 'magic',
          damageType: 'magic',
          attackKind: 'magic_shadow',
          maxHit: 45,
          impactDelayTicks: impactTicks,
          sourceDeathPolicy: 'persist',
        },
      });
      const accurate = attack?.accuracySucceeded === true;
      const damage = accurate && typeof attack?.rolledDamage === 'number' ? attack.rolledDamage : 0;
      const checkedPrayer = player.activePrayer;
      if (checkedPrayer === PrayerType.ProtectMagic && damage > 0) {
        // M:t172 and E:t240 drain at windup. Rounding up one point per ten
        // pre-prayer damage fits the 19 isolated casts in A–P.
        ctx.drainPlayerPrayer(Math.ceil(damage / 10));
      }
      this.hazards.push({
        kind: 'blood',
        tile: ctx.playerPos,
        tick: ctx.tick + impactTicks,
        checkedPrayer,
        damage,
      });
      this.cast(boss, ctx, VERZIK_PHASE_TWO_SPOTS.blood, impactTicks, 96, 8, 128, true, {
        spotAnimId: accurate ? VERZIK_PHASE_TWO_SPOTS.bloodImpact : VERZIK_PHASE_TWO_SPOTS.bloodSplash,
        height: accurate ? 0 : 96,
      });
      return;
    }

    // All 78 group bolts follow four urn turns. Blood can delay a due bolt (A:t176).
    if (this.urnTurns === 4) {
      this.urnTurns = 0;
      this.hazards.push({ kind: 'lightning', tile: ctx.playerPos, tick: ctx.tick + impactTicks });
      this.cast(boss, ctx, VERZIK_PHASE_TWO_SPOTS.lightning, impactTicks, 96, 12, 128, true);
      return;
    }

    // The missed mark still spends a turn in the lightning rotation (S3:t479–493,
    // S7:t371–383 and S11:t378–392).
    this.urnTurns++;
    if (!this.queueUrnbomb(ctx.playerPos, ctx.tick, impactTicks)) {
      // S11:t418–502 repeats purple after twenty turns, including a missed mark at t498.
      this.attacksUntilPurple = Math.max(0, this.attacksUntilPurple - 1);
      return;
    }
    this.recordAttack(boss, ctx.tick);
    // A:t16–18 and C:t72–77 fit the common flight rule. H13:t414–421
    // can leave an eleven-tile mark at +5 without taking cabbage damage.
    playUrnbombCue(boss, ctx, impactTicks);
  }

  queueUrnbomb(tile: Coordinate, windupTick: number, impactTicks: number): boolean {
    // A volley skips a tile still marked for its current landing tick (B:t44/48, I:t28/32).
    if (
      this.hazards.some(
        (hit) => hit.kind === 'urnbomb' && hit.tick >= windupTick && chebyshevDistance(hit.tile, tile) === 0,
      )
    ) {
      return false;
    }
    this.hazards.push({ kind: 'urnbomb', tile, tick: windupTick + impactTicks });
    return true;
  }

  resolveHazards(ctx: EncounterContext): EnvironmentalDamage[] {
    this.hazards = this.hazards.filter((hit) => hit.tick >= ctx.tick);
    const result: EnvironmentalDamage[] = [];
    for (const hit of this.hazards) {
      if (hit.tick !== ctx.tick) continue;
      switch (hit.kind) {
        case 'urnbomb':
          // All 910 impacts play at the marked tile even if the player dodges.
          ctx.tickEvents.emit({ type: VERZIK_IMPACT_AUDIO_EVENT, impact: 'urnbomb', position: hit.tile });
          if (chebyshevDistance(hit.tile, ctx.playerPos) === 0) {
            // A finite model consistent with the isolated 15–25 protected hits, including B:t62.
            result.push({
              source: URNBOMB_SOURCE,
              attackType: 'range',
              baseDamage: [30, 50],
              prayerReduction: { type: 'reduce', value: 0.5 },
            });
          }
          break;
        case 'bounce': {
          const boss = ctx.world.getNpc(VERZIK_ACTOR_ID);
          if (!boss?.alive || !ctx.world.getPlayer()?.alive) break;
          this.knockBack(hit.tile, ctx);
          result.push({
            source: 'Verzik bounce',
            attackType: 'melee',
            baseDamage: hit.damage ?? 0,
            prayerReduction: { type: 'bypass' },
          });
          break;
        }
        case 'lightning': {
          // A:t42 plays the impact at the recipient's pre-move tile.
          ctx.tickEvents.emit({ type: VERZIK_IMPACT_AUDIO_EVENT, impact: 'lightning', position: ctx.playerPos });
          const player = ctx.world.getPlayer();
          if (!player?.alive) break;
          // Apply the published 40% boots reduction to the observed solo roll.
          // https://oldschool.runescape.wiki/w/Insulated_boots
          const wearingInsulatedBoots = player.equipment.boots === INSULATED_BOOTS;
          // The engine rolls the plain range as it lands and caps it at the previous tick's HP (its
          // tick-eat cap). The boots' rounded reduction is not a range, so only that roll is drawn here.
          const baseDamage = wearingInsulatedBoots
            ? Math.floor((resolveDamage(SOLO_LIGHTNING_DAMAGE, ctx.rollCombat ?? (() => 0)) * 3) / 5)
            : SOLO_LIGHTNING_DAMAGE;
          result.push({
            source: 'Verzik lightning',
            attackType: 'typeless',
            baseDamage,
            hpAtCalculation: Math.min(hit.hpCap ?? player.vitals.hp, player.vitals.hp),
          });
          break;
        }
        case 'purple': {
          ctx.tickEvents.emit({ type: VERZIK_IMPACT_AUDIO_EVENT, impact: 'purple', position: hit.tile });
          const distance = chebyshevDistance(hit.tile, ctx.playerPos);
          if (distance <= 1) {
            // G:t118 shows 55 on the center. All seven adjacent exposures in A–J took 8–12.
            result.push({
              source: 'Verzik purple projectile',
              attackType: 'typeless',
              baseDamage: distance === 0 ? [0, 78] : [8, 12],
            });
          }
          const previous = ctx.world.getNpc(PURPLE_ID);
          if (ctx.world.getNpc(VERZIK_ACTOR_ID)?.alive && !previous?.alive) {
            // The new Athanatos reuses the id, so a dead one still on its death clip makes way.
            if (previous) ctx.despawnNpc(PURPLE_ID);
            const purple = createVerzikNpc({
              id: PURPLE_ID,
              npcTypeId: VERZIK_ATHANATOS_NPC_ID,
              position: [hit.tile[0] - 1, hit.tile[1] - 1],
              size: 3,
              hp: ATHANATOS_HP,
              tick: ctx.tick,
            });
            // A:t37 spawns facing 768, the closest octant to the exact bearing 731.
            faceTile(purple, VERZIK_PHASE_TWO_CENTER);
            purple.facing = (Math.round(purple.facing / 256) * 256) & 2047;
            ctx.spawnNpc({
              ...purple,
              archetypeId: 'Nylocas Athanatos',
              role: 'minion',
              formulaStats: structuredClone(ATHANATOS_STATS),
              // Its own two-point regeneration in processPostTick replaces the default NPC timer.
              hitpointRegenIntervalTicks: false,
            });
          }
          break;
        }
        case 'blood':
          result.push({
            source: BLOOD_SOURCE,
            attackType: 'magic',
            baseDamage: hit.damage ?? 0,
            checkedPrayer: hit.checkedPrayer ?? null,
          });
      }
    }
    return result;
  }

  onPlayerDamage(source: string, baseDamage: number, prayedCorrectly: boolean | null): void {
    // The urn's line goes with an applied hit, lethal or not, never one a death earlier in the batch discarded.
    if (source === URNBOMB_SOURCE) this.ateUrnbomb = true;
    if (source !== BLOOD_SOURCE) return;
    // Mod Ash, 2020-07-20, via the Wiki strategy guide. The heal uses half the
    // prayer-adjusted roll even though protection blocks the player's entire hit.
    this.bloodHealing += Math.floor(baseDamage / (prayedCorrectly ? 4 : 2));
  }

  prepareNpcBand(ctx: EncounterContext): void {
    // Right after this tick's hazard batch.
    if (this.ateUrnbomb) emitVerzikMistake(ctx.tickEvents, 'bomb');
    this.ateUrnbomb = false;
    // E:t132 drops below the red threshold during the bounce turn. The first
    // Matomenos windup is the next slot at t136, as in the other first summons.
    const boss = ctx.world.getNpc(VERZIK_ACTOR_ID);
    this.belowRedThresholdAtStart = boss !== null && boss.vitals.hp <= Math.floor(boss.vitals.maxHp * RED_HP_FRACTION);
    const red = this.redId === null ? null : ctx.world.getNpc(this.redId);
    if (!red) return;
    const animationTick = this.redExitAnimationAt ?? red.deathAnimationTick;
    if (animationTick == null || ctx.tick < animationTick + RED_DEATH_RETENTION) return;
    ctx.despawnNpc(red.id);
    this.redId = null;
    this.redExitAnimationAt = null;
  }

  resolveAthanatosTransfer(boss: NpcActor, ctx: EncounterContext): void {
    if (
      boss.combat.lastAttackTick !== ctx.tick ||
      this.poisonMarkedTick === null ||
      this.poisonMarkedTick >= ctx.tick ||
      this.poisonTransferTick !== null
    )
      return;
    const purple = ctx.world.getNpc(PURPLE_ID);
    if (!purple?.alive || ctx.tick < (purple.spawnTick ?? ctx.tick) + 2) return;

    // All 22 poison splats fall on the first boss attack slot after the aura,
    // including the lightning in C:t75/76 and the bounce in K:t43/44.
    this.poisonTransferTick = ctx.tick;
    beginAddExit(purple);
    emitNyloTransfer(purple, boss, 'poisonTransfer', ctx);
    ctx.applyNpcImpact?.({
      attackerId: purple.id,
      targetId: boss.id,
      attackKind: 'typeless',
      style: 'typeless',
      // An empirical estimate, not proven endpoints: Blert.io's 110 inferred solo transfers spread
      // over 65–75, and the packet captures show 65 and 67 (Hard Mode) and 70 and 74 (Normal Mode).
      rolledDamage: [65, 75],
      accuracySucceeded: true,
      hitsplatType: 'poison',
      sourceDeathPolicy: 'persist',
    });
  }

  processPostTick(ctx: EncounterContext): void {
    const lightning = this.hazards.find(({ kind, tick }) => kind === 'lightning' && tick === ctx.tick + 1);
    if (lightning) {
      // The footage shows a 2 splat when eating from 2 HP at impact. Use the
      // previous tick's HP as the cap for a landing-tick eat.
      // https://www.youtube.com/watch?v=DfWGqABnUmQ&t=5573s
      lightning.hpCap = ctx.world.getPlayer()?.vitals.hp;
    }
    const boss = ctx.world.getNpc(VERZIK_ACTOR_ID);
    if (this.bloodHealing > 0) {
      applyNpcHealing(boss, this.bloodHealing, ctx.tickEvents);
      this.bloodHealing = 0;
    }
    const red = this.redId === null ? null : ctx.world.getNpc(this.redId);
    if (red?.alive && boss?.alive && ctx.tick === (red.spawnTick ?? 0) + RED_ABSORB_DELAY) {
      applyNpcHealing(boss, red.vitals.hp, ctx.tickEvents);
      emitNyloTransfer(red, boss, 'heal', ctx);
      this.startMatomenosExit(red, ctx.tick);
    }
    if (red?.alive && ctx.tick === this.redExitAnimationAt) {
      emitVerzikCue(ctx, red, 'absorb');
    }
    const purple = ctx.world.getNpc(PURPLE_ID);
    if (!boss?.alive || !purple?.alive) return;
    const age = ctx.tick - (purple.spawnTick ?? ctx.tick);
    if (age === 1) {
      // A:t38 and 19 other later-index adds settle on the boss center by the following tick.
      faceTile(purple, VERZIK_PHASE_TWO_CENTER);
    }
    if (this.poisonTransferTick !== null) {
      // The sim registers Athanatos after Verzik, matching the +1 animation in
      // 20 captures. Both lower-index cases in N animate at +2.
      if (ctx.tick === this.poisonTransferTick + 1) emitVerzikCue(ctx, purple, 'poison');
      if (ctx.tick >= this.poisonTransferTick + 3) {
        ctx.despawnNpc(PURPLE_ID);
        this.poisonMarkedTick = null;
        this.poisonTransferTick = null;
      }
      return;
    }
    // B:t36–37 and D:t48–49 show early regeneration without a heal splat.
    // The periodic amount and spacing approximate the captured health bars.
    if (age % 10 === 3) purple.vitals.hp = Math.min(purple.vitals.maxHp, purple.vitals.hp + 2);
    if (boss.combat.lastAttackTick !== ctx.tick || age < 2) return;
    if (ctx.rollCombat) {
      // All 68 heals in the earlier slot audit, a subset of A–P's 91 (all on an attack slot; facts
      // spec, Athanatos healing), land on Verzik's urn-animation or bounce slot (A:t40, B:t36).
      // A:t152–164 pauses healing through the red windup and its recovery.
      applyNpcHealing(boss, resolveDamage([9, 11], ctx.rollCombat), ctx.tickEvents);
      emitNyloTransfer(purple, boss, 'heal', ctx);
    }
  }

  onBossDefeated(ctx: EncounterContext, defeatTick: number): void {
    const red = this.redId === null ? null : ctx.world.getNpc(this.redId);
    if (red?.alive && this.redExitAnimationAt === null) {
      // A:t302–304 and G:t251–253 dismiss the living adds with no healing transfer.
      if (this.startMatomenosExit(red, defeatTick) <= ctx.tick) emitVerzikCue(ctx, red, 'absorb');
    }
    ctx.despawnNpc(PURPLE_ID);
  }

  private startMatomenosExit(red: NpcActor, tick: number): number {
    // A:t240–284 shows the transfer on +40 and the two death clips on +41 and +42.
    // B:t179–184 shows the same three-tick movement floor and two-tick removal on a kill.
    beginAddExit(red);
    this.redExitAnimationAt = queuedDeathAnimationTick(tick, red.lastStepTick);
    return this.redExitAnimationAt;
  }

  private knockBack(tile: Coordinate, ctx: EncounterContext): void {
    const [offsetX, offsetY] = [tile[0] - VERZIK_PHASE_TWO_CENTER[0], tile[1] - VERZIK_PHASE_TWO_CENTER[1]];
    // A:t21 and E:t45 fit rounding the outward bearing up to an octant. The center has no outward
    // bearing: all five Normal Mode center stomps on Blert.io go south, to (32,21), whatever her facing.
    const bearing = offsetX === 0 && offsetY === 0 ? 0 : exactBearing(offsetX, offsetY);
    const octant = Math.ceil(bearing / 256) % BOUNCE_DIRECTIONS.length;
    const [dx, dy] = BOUNCE_DIRECTIONS[octant];
    // N:t132–133 travels five tiles from inside the footprint. Adjacent bounces travel three.
    const underBoss = chebyshevDistanceToRect(...tile, ...VERZIK_FOOTPRINT.position, VERZIK_FOOTPRINT.size) === 0;
    const steps = underBoss ? 5 : 3;
    let position = tile;
    for (let i = 0; i < steps; i++) {
      const next: Coordinate = [position[0] + dx, position[1] + dy];
      if (!isWalkableTile(...next) || !canNpcTakeStep(position, next, { width: 1, height: 1 })) break;
      position = next;
    }
    const south = VERZIK_FOOTPRINT.position[1];
    const north = south + VERZIK_FOOTPRINT.size;
    // In all 59 Phase 2 reactions the player turns towards the side the bounce exits, even
    // for a diagonal slide. I:t124/125 leaves the northeast corner facing north.
    let targetFacing = octant * 256;
    if (tile[1] >= north || (offsetX === 0 && offsetY > 0)) targetFacing = 1024;
    else if (tile[1] < south || (offsetX === 0 && offsetY < 0)) targetFacing = 0;
    else if (offsetX > 0) targetFacing = 1536;
    else if (offsetX < 0) targetFacing = 512;
    ctx.forceMovePlayer(position, { sequenceId: VERZIK_BOUNCE_PLAYER_SEQ_ID });
    emitVerzikMistake(ctx.tickEvents, 'bounce');
    const player = ctx.world.getPlayer();
    if (player) player.facing = targetFacing;
    // A:t61/63 ate during recovery. Attacks resume at reaction +4 (windup +5): 17 Blert.io victims
    // attack then and none earlier, e.g. ff196fc1-fefe-4c13-8656-67d28890e2e2 t470/471/475.
    this.stunUntil = ctx.tick + 4;
    // In A:t21–27, walk clicks on +5 leave the player on the marked tile. D:t49–56 steps away at +6,
    // and all 25 Blert.io solo victims first move at windup +7 or later.
    ctx.bindPlayerMovementUntil(ctx.tick + 6);
  }

  private recordAttack(boss: NpcActor, tick: number): void {
    boss.combat.lastAttackTick = tick;
    this.attacksUntilPurple = Math.max(0, this.attacksUntilPurple - 1);
  }

  private cast(
    boss: NpcActor,
    ctx: EncounterContext,
    spotAnimId: number,
    ticks: number,
    endHeight: number,
    slope: number,
    startOffset: number,
    followPlayer: boolean,
    impactGraphic?: { spotAnimId: number; height: number },
  ): void {
    const player = ctx.world.getPlayer();
    if (!player) return;
    this.recordAttack(boss, ctx.tick);
    faceTile(boss, ctx.playerPos);
    const target: NpcVisualTarget = followPlayer
      ? actorVisualTarget(player)
      : { kind: 'tile', position: ctx.playerPos };
    const arrivalCycles = ticks * 30;
    emitVerzikCue(ctx, boss, 'urnbomb', {
      projectiles: [
        {
          spotAnimId,
          sourcePosition: npcProjectileSource(boss),
          target,
          startDelayCycles: 21,
          endDelayCycles: arrivalCycles,
          startHeight: 280,
          endHeight,
          slope,
          startOffset,
        },
      ],
      graphics:
        impactGraphic === undefined
          ? []
          : [
              {
                ...impactGraphic,
                target: followPlayer ? { kind: 'attached', actorId: player.id } : target,
                delayCycles: arrivalCycles,
              },
            ],
    });
  }
}
