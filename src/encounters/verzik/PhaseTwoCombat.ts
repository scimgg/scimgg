import { isNpcBound, type NpcActor } from '../../core/actors/NpcActor';
import type { ActorId, NpcFormulaStats } from '../../core/actors/types';
import type { TargetHitParams, TargetHitResolution } from '../../core/combat/CombatSystem';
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
  EncounterPartyMember,
  EncounterPlayerAttackContext,
  EncounterPlayerAttackHitRoll,
  EncounterPlayerAttackStartedInfo,
  EnvironmentalDamage,
  NpcMovementRequest,
} from '../../core/encounters/types';
import {
  type EncounterGraphicCue,
  emitEncounterVisual,
  type NpcProjectileCue,
  type NpcVisualTarget,
} from '../../core/events/encounterVisual';
import { queuedDeathAnimationTick } from '../../core/npcDeath';
import { canNpcTakeStep, isArenaFootprintWalkable } from '../../core/npcMovementCollision';
import { createNpcStepOccupancyPredicate, npcFootprintsOverlap } from '../../core/npcOccupancy';
import { findNpcTileRoute } from '../../core/npcRouteFinding';
import { createNpcDefinition } from '../../core/npcs';
import { getEquipmentCombatBaseId } from '../../data/equipmentCombatFamilies';
import { actorVisualTarget, npcProjectileSource } from '../../npcs/projectileCue';
import { beginAddExit, createVerzikNpc, VERZIK_ADD_STATS } from '../../npcs/verzik/actors';
import { athanatosHp, matomenosHp, verzikMaxHp } from '../../npcs/verzik/scaling';
import { type Coordinate, PrayerType } from '../../types/simulation';
import {
  VERZIK_ACTOR_ID,
  VERZIK_ATHANATOS_NPC_ID,
  VERZIK_BOUNCE_PLAYER_SEQ_ID,
  VERZIK_BOUNCE_WINDUP_DELAY_CYCLES,
  VERZIK_DEFENCE_DRAIN_MESSAGE,
  VERZIK_FOOTPRINT,
  VERZIK_IMPACT_AUDIO_EVENT,
  VERZIK_MATOMENOS_ABSORB_SEQ_ID,
  VERZIK_MATOMENOS_NPC_ID,
  VERZIK_MATOMENOS_SPAWNS,
  VERZIK_PHASE_TWO_CENTER,
  VERZIK_PHASE_TWO_NPC_ID,
  VERZIK_PHASE_TWO_SEQS,
  VERZIK_PHASE_TWO_SPOTS,
  VERZIK_URNBOMB_IMPACT_ID,
  VERZIK_URNBOMB_PROJECTILE_ID,
} from './constants';
import { emitVerzikCue, emitVerzikDialogue, faceTile } from './cues';
import {
  BOUNCE_MAX_HIT,
  canBounce,
  PHASE_TWO_INTERVAL,
  PHASE_TWO_OPENING_DELAY,
  phaseTwoProjectileImpactTicks,
  purpleDamage,
  RED_HEALING_END_OFFSET,
  RED_INTERVAL,
  RED_RECOVERY,
  URNBOMB_DAMAGE,
} from './hazards';
import { emitVerzikMistake } from './mistakes';
import { livingPlayers, pickPlayer, type VerzikPlayers } from './players';

const ATTACKS_BETWEEN_PURPLE = 20;
// Every eligible turn, the opening included. A pooled calibration, not a recovered rule: 81/223 first
// eligible Normal Mode turns cast it on Blert.io, 66/197 without the dominant solo player, and solo
// players differ (facts spec, Lightning and Nylocas).
const PURPLE_CAST_CHANCE = 1 / 3;
const RED_HP_FRACTION = 0.35;
/** Her hitpoints at or below which the Reds start. */
export const phaseTwoRedsHp = (maxHp: number): number => Math.floor(maxHp * RED_HP_FRACTION);
const RED_ABSORB_DELAY = 40;
const RED_DEATH_RETENTION = 2;
const RED_WANDER_RADIUS = 3;
const BLOOD_SOURCE = 'Verzik blood spell';
const URNBOMB_SOURCE = 'Verzik urnbomb';
const PURPLE_ID = 'verzik-athanatos';
const INSULATED_BOOTS = 7159;
/** Her choice when some are in that reach and some are not, whatever the number of either (facts spec, Phase 2 targets). */
const BOUNCE_CHANCE = 1 / 2;
/** What the bolt deals to one player it passes on from, and to the one it stops at. A lone player's is weaker. */
const LIGHTNING_PASS_DAMAGE: [number, number] = [3, 7];
const LIGHTNING_FINAL_DAMAGE: [number, number] = [45, 49];
const SOLO_LIGHTNING_DAMAGE: [number, number] = [10, 14];
const LIGHTNING_VERZIK_DAMAGE: [number, number] = [15, 20];
const LIGHTNING_PASS_RANGE = 9;
/** The bolt stops at the fourth player it reaches. */
const LIGHTNING_MAX_PLAYERS = 4;
/** The blood spell reaches everyone this close to its target. */
const BLOOD_REACH = 1;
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

/** The first tile of her footprint on the straight line from one player to another, where a bolt between them ends. */
function lightningStrikeTile([x, y]: Coordinate, to: Coordinate): Coordinate | null {
  const [dx, dy] = [to[0] - x, to[1] - y];
  const steps = Math.max(Math.abs(dx), Math.abs(dy));
  for (let step = 1; step <= steps; step++) {
    const tile: Coordinate = [x + Math.trunc((dx * step) / steps), y + Math.trunc((dy * step) / steps)];
    if (chebyshevDistanceToRect(...tile, ...VERZIK_FOOTPRINT.position, VERZIK_FOOTPRINT.size) === 0) return tile;
  }
  return null;
}

/** What lands on `tick`: on a tile, or, with a `targetId`, on one player wherever they stand. */
type Hazard = { readonly tick: number } & (
  | { readonly kind: 'urnbomb' | 'purple'; readonly tile: Coordinate }
  | { readonly kind: 'bounce'; readonly targetId: ActorId; readonly tile: Coordinate; readonly damage: number }
  | {
      readonly kind: 'blood';
      readonly targetId: ActorId;
      readonly damage: number;
      readonly checkedPrayer: PrayerType | null;
    }
  | LightningBolt
  | { readonly kind: 'lightning-on-her' }
);
interface LightningBolt {
  readonly kind: 'lightning';
  readonly tick: number;
  readonly targetId: ActorId;
  /** Everyone it has already passed through. */
  readonly passed: readonly ActorId[];
  hpCap?: number;
}

interface Matomenos {
  readonly id: string;
  readonly home: Coordinate;
  destination: Coordinate | null;
  exitAnimationAt: number | null;
}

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

export function createPhaseTwoBoss(raidScale: number, spawnTick?: number): NpcActor {
  const base = createVerzikNpc({
    id: VERZIK_ACTOR_ID,
    npcTypeId: VERZIK_PHASE_TWO_NPC_ID,
    position: VERZIK_FOOTPRINT.position,
    size: VERZIK_FOOTPRINT.size,
    hp: verzikMaxHp(raidScale),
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
      attackSpeed: PHASE_TWO_INTERVAL,
      attackStyle: 'range',
      nextActionTick: (spawnTick ?? 0) + PHASE_TWO_OPENING_DELAY,
      animations: { ...base.combat.animations, death: VERZIK_PHASE_TWO_SEQS.death },
    },
  };
  return phaseTwoBossDefinition.createActor(boss, {});
}

export const phaseTwoBossDefinition = createNpcDefinition<Record<string, never>, PhaseTwoCombat>({
  id: VERZIK_ACTOR_ID,
  attackTimer: ({ actor, config }) => config.attackTimer(actor),
});

/** One volley: an urnbomb at each of `tiles`, all in flight for as long. */
function playUrnbombCue(
  boss: NpcActor,
  ctx: EncounterContext,
  tiles: readonly Coordinate[],
  impactTicks: number,
): void {
  const sourcePosition = npcProjectileSource(boss);
  const arrivalCycles = impactTicks * 30;
  const targets = tiles.map((position) => ({ kind: 'tile' as const, position }));
  emitEncounterVisual(ctx.tickEvents, {
    animations: [{ actorId: boss.id, clipId: 'urnbomb', delayCycles: 0 }],
    projectiles: targets.map((target) => ({
      spotAnimId: VERZIK_URNBOMB_PROJECTILE_ID,
      sourcePosition,
      target,
      startDelayCycles: 21,
      endDelayCycles: arrivalCycles,
      startHeight: 280,
      endHeight: 0,
      slope: 12,
      startOffset: 128,
    })),
    graphics: targets.map((target) => ({
      spotAnimId: VERZIK_URNBOMB_IMPACT_ID,
      target,
      delayCycles: arrivalCycles,
      height: 0,
    })),
  });
}

export class PhaseTwoCombat {
  private urnTurns = 0;
  private attacksUntilPurple = 0;
  private poisonMarkedTick: number | null = null;
  private poisonTransferTick: number | null = null;
  private belowRedThresholdAtStart = false;
  private nextRed: number | null = null;
  private reds: Matomenos[] = [];
  private absorptionUntil = 0;
  private bloodHealing = 0;
  private hazards: Hazard[] = [];
  private raidScale = 1;

  constructor(private readonly players: VerzikPlayers) {}

  get redsStarted(): boolean {
    return this.nextRed !== null;
  }

  attackTimer(boss: NpcActor) {
    if (!boss.alive) return null;
    const { nextActionTick, attackSpeed } = boss.combat;
    // A:t192–196 reserves the slot before repeat Reds for absorption.
    const nextAttackTick = this.nextRed === nextActionTick + PHASE_TWO_INTERVAL ? this.nextRed : nextActionTick;
    return { nextAttackTick, attackSpeed };
  }

  reset(raidScale: number): void {
    this.raidScale = raidScale;
    this.urnTurns = 0;
    this.attacksUntilPurple = 0;
    this.poisonMarkedTick = null;
    this.poisonTransferTick = null;
    this.belowRedThresholdAtStart = false;
    this.nextRed = null;
    this.reds = [];
    this.absorptionUntil = 0;
    this.bloodHealing = 0;
    this.hazards = [];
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
    if (info.targetId !== PURPLE_ID) return;
    const purple = ctx.world.getNpc(PURPLE_ID);
    // A thrall's launch names the thrall, which carries nobody's poison.
    const player = ctx.world.getPlayerById(info.sourceId);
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

  moveMatomenos(red: NpcActor, ctx: EncounterContext): NpcMovementRequest[] {
    const walk = this.reds.find(({ id }) => id === red.id);
    const boss = ctx.world.getNpc(VERZIK_ACTOR_ID);
    const age = ctx.tick - (red.spawnTick ?? ctx.tick);
    const roll = ctx.rollCombat;
    if (!walk || !boss?.alive || !roll || age < 3 || age >= RED_ABSORB_DELAY || isNpcBound(red, ctx.tick)) return [];
    const canOccupy = (position: Coordinate, size: number) =>
      chebyshevDistance(position, walk.home) <= RED_WANDER_RADIUS &&
      isArenaFootprintWalkable(position, size) &&
      !npcFootprintsOverlap({ position, size }, boss);
    if (!walk.destination) {
      // Capture paths stay within three tiles of home and walk in short bursts from age +3.
      // Choose a new destination at roughly the observed idle interval. See the facts spec.
      if (roll() >= 1 / 8) return [];
      const candidates: Coordinate[] = [];
      for (let dx = -RED_WANDER_RADIUS; dx <= RED_WANDER_RADIUS; dx++) {
        for (let dy = -RED_WANDER_RADIUS; dy <= RED_WANDER_RADIUS; dy++) {
          const tile: Coordinate = [walk.home[0] + dx, walk.home[1] + dy];
          if (chebyshevDistance(tile, red.position) > 0 && canOccupy(tile, red.size)) candidates.push(tile);
        }
      }
      walk.destination = candidates[Math.floor(roll() * candidates.length)] ?? null;
      if (!walk.destination) return [];
    }
    const route = findNpcTileRoute({
      source: red.position,
      destination: walk.destination,
      size: red.size,
      canOccupy,
      canStep: createNpcStepOccupancyPredicate(ctx.world.occupancy),
    });
    const step = route.kind === 'exact' ? route.steps[0] : undefined;
    if (route.kind !== 'exact' || route.steps.length <= 1) walk.destination = null;
    return step ? [{ npcId: red.id, path: [step] }] : [];
  }

  processNpcTick(
    boss: NpcActor,
    ctx: EncounterContext,
    { castsPurple, summonCombatNylo }: { castsPurple: boolean; summonCombatNylo: () => void },
  ): void {
    if (ctx.tick < boss.combat.nextActionTick) return;
    const players = livingPlayers(ctx);
    const roll = ctx.rollCombat;
    if (!players[0].actor.alive || !roll) return;
    boss.combat.nextActionTick = ctx.tick + PHASE_TWO_INTERVAL;

    // All captured repeats have an empty slot four ticks before their windup.
    // It coincides with the first Matomenos absorption tick (A:t192/196).
    if (this.nextRed === ctx.tick + PHASE_TWO_INTERVAL) return;

    if ((this.nextRed === null && this.belowRedThresholdAtStart) || this.nextRed === ctx.tick) {
      this.summonReds(boss, ctx, players.length);
      return;
    }

    const { target, bounced } = this.pickTurnTarget(boss, players, roll);
    if (bounced) {
      this.bounce(boss, ctx, target);
      return;
    }

    const impactTicks = phaseTwoProjectileImpactTicks(target.position);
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
      const tile: NpcVisualTarget = { kind: 'tile', position: target.position };
      this.hazards.push({ kind: 'purple', tile: target.position, tick: ctx.tick + purpleFlight });
      this.cast(boss, ctx, target.position, {
        projectile: {
          spotAnimId: VERZIK_PHASE_TWO_SPOTS.purple,
          target: tile,
          endDelayCycles: purpleFlight * 30,
          endHeight: 5,
          slope: 0,
          startOffset: 64,
        },
        graphics: [
          {
            spotAnimId: VERZIK_PHASE_TWO_SPOTS.purpleImpact,
            height: 0,
            target: tile,
            delayCycles: purpleFlight * 30,
          },
        ],
      });
      // C:t52–136 and the public solo replays show at least twenty intervening attacks.
      this.attacksUntilPurple = ATTACKS_BETWEEN_PURPLE;
      return;
    }

    // Mod Ash's Phase 2.5 rate matches the 184 blood casts in 246 projectile turns in A–P.
    // https://oldschool.runescape.wiki/w/Theatre_of_Blood/Strategies#Phase_2.5
    if (this.nextRed !== null && roll() < 0.75) {
      this.castBlood(boss, ctx, target, impactTicks);
      return;
    }

    // All 78 group bolts follow four urn turns. Blood can delay a due bolt (A:t176).
    if (this.urnTurns === 4) {
      this.urnTurns = 0;
      this.hazards.push({ kind: 'lightning', targetId: target.id, passed: [], tick: ctx.tick + impactTicks });
      this.cast(boss, ctx, target.position, {
        projectile: {
          spotAnimId: VERZIK_PHASE_TWO_SPOTS.lightning,
          target: actorVisualTarget(target.actor),
          endDelayCycles: impactTicks * 30,
          endHeight: 96,
          slope: 12,
          startOffset: 128,
        },
      });
      return;
    }

    // The missed mark still spends a turn in the lightning rotation (S3:t479–493,
    // S7:t371–383 and S11:t378–392).
    this.urnTurns++;
    // One at the tile of each player, those in reach of her included, and only one where several stand.
    const marked = players
      .map(({ position }) => position)
      .filter((tile) => this.queueUrnbomb(tile, ctx.tick, impactTicks));
    if (marked.length === 0) {
      // S11:t418–502 repeats purple after twenty turns, including a missed mark at t498.
      this.attacksUntilPurple = Math.max(0, this.attacksUntilPurple - 1);
      return;
    }
    this.recordAttack(boss, ctx.tick);
    // A:t16 faces the pre-move tile. A:t92 needs the truncated bearing to match the recorded turn.
    faceTile(boss, target.position);
    // A:t16–18 and C:t72–77 fit the common flight rule. H13:t414–421
    // can leave an eleven-tile mark at +5 without taking cabbage damage.
    playUrnbombCue(boss, ctx, marked, impactTicks);
  }

  /**
   * Whom her turn is for, drawn afresh each time. With someone in reach she bounces one of them, by even chance if
   * others are out of reach; the shot she takes instead is never for anyone in reach.
   */
  private pickTurnTarget(
    boss: NpcActor,
    players: readonly EncounterPartyMember[],
    roll: () => number,
  ): { readonly target: EncounterPartyMember; readonly bounced: boolean } {
    const inReach = ({ position }: EncounterPartyMember) => canBounce(position, boss);
    const near = players.filter(inReach);
    const far = players.filter((player) => !inReach(player));
    const bounced = near.length > 0 && (far.length === 0 || roll() < BOUNCE_CHANCE);
    return { target: pickPlayer(bounced ? near : far, roll), bounced };
  }

  /** One Matomenos for each player, up to two: the first in the west, the second in the east. */
  private summonReds(boss: NpcActor, ctx: EncounterContext, players: number): void {
    this.nextRed = ctx.tick + RED_INTERVAL;
    this.absorptionUntil = ctx.tick + RED_HEALING_END_OFFSET;
    boss.combat.nextActionTick = ctx.tick + RED_RECOVERY;
    this.reds = VERZIK_MATOMENOS_SPAWNS.slice(0, players).map((home, index) => ({
      id: `verzik-matomenos-${ctx.tick}${index === 0 ? '' : '-east'}`,
      home,
      destination: null,
      exitAnimationAt: null,
    }));
    for (const { id, home } of this.reds) {
      const red = createVerzikNpc({
        id,
        npcTypeId: VERZIK_MATOMENOS_NPC_ID,
        position: home,
        size: 2,
        hp: matomenosHp(this.raidScale),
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
    }
    emitVerzikCue(ctx, boss, 'reds');
    // The first one's sound goes with her cue (`verzikAudioRules`).
    for (const { home } of this.reds.slice(1)) {
      ctx.tickEvents.emit({ type: VERZIK_IMPACT_AUDIO_EVENT, impact: 'matomenosAppear', position: home });
    }
  }

  private bounce(
    boss: NpcActor,
    ctx: EncounterContext,
    { id, actor, position, rollCombat }: EncounterPartyMember,
  ): void {
    const reach = chebyshevDistanceToRect(...position, ...boss.position, boss.size);
    // N:t132 shows an overhead on the underneath stomp windup.
    if (reach === 0) emitVerzikDialogue(ctx.tickEvents, boss.id, "There's nothing for you there!");
    // The windup already discards a walk on A:t20 and E:t44. Impact extends the stun.
    this.players.of(id).stunUntil = ctx.tick + 1;
    this.recordAttack(boss, ctx.tick);
    faceTile(boss, position);
    const attack = resolveAttackRequest({
      attacker: boss,
      target: actor,
      random: rollCombat,
      plan: {
        formulaStyle: 'melee_crush',
        damageType: 'melee',
        attackKind: 'melee_crush',
        maxHit: reach === 0 ? BOUNCE_MAX_HIT.under : BOUNCE_MAX_HIT.beside,
        // Wiki Phase 2 strategy: the underneath stomp connects through any defence roll.
        alwaysHits: reach === 0,
        impactDelayTicks: 1,
        sourceDeathPolicy: 'cancel-before-impact',
      },
    });
    this.hazards.push({
      kind: 'bounce',
      targetId: id,
      tile: position,
      tick: ctx.tick + 1,
      damage: attack?.accuracySucceeded && typeof attack.rolledDamage === 'number' ? attack.rolledDamage : 0,
    });
    // All 77 recorded roars are ten cycles after the cache frame's native offset.
    emitVerzikCue(ctx, boss, 'bounce', { delayCycles: VERZIK_BOUNCE_WINDUP_DELAY_CYCLES });
  }

  /**
   * One projectile, at `target`. The spell reaches everyone within a tile of them as she casts it, each with an
   * accuracy roll of their own and its graphic, wherever they go meanwhile.
   */
  private castBlood(boss: NpcActor, ctx: EncounterContext, target: EncounterPartyMember, impactTicks: number): void {
    const others = livingPlayers(ctx).filter(
      ({ id, position }) => id !== target.id && chebyshevDistance(position, target.position) <= BLOOD_REACH,
    );
    const graphics: EncounterGraphicCue[] = [];
    for (const { id, actor, rollCombat, drainPrayer } of [target, ...others]) {
      // J:t140–142 plays the normal projectile but schedules the magic splash
      // on a miss. Use the shared NPC magic accuracy roll at windup.
      const attack = resolveAttackRequest({
        attacker: boss,
        target: actor,
        random: rollCombat,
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
      const checkedPrayer = actor.activePrayer;
      if (checkedPrayer === PrayerType.ProtectMagic && damage > 0) {
        // M:t172 and E:t240 drain at windup. Rounding up one point per ten
        // pre-prayer damage fits the 19 isolated casts in A–P.
        drainPrayer(Math.ceil(damage / 10));
      }
      this.hazards.push({ kind: 'blood', targetId: id, tick: ctx.tick + impactTicks, checkedPrayer, damage });
      graphics.push({
        spotAnimId: accurate ? VERZIK_PHASE_TWO_SPOTS.bloodImpact : VERZIK_PHASE_TWO_SPOTS.bloodSplash,
        height: accurate ? 0 : 96,
        target: { kind: 'attached', actorId: id },
        delayCycles: impactTicks * 30,
      });
    }
    this.cast(boss, ctx, target.position, {
      projectile: {
        spotAnimId: VERZIK_PHASE_TWO_SPOTS.blood,
        target: actorVisualTarget(target.actor),
        endDelayCycles: impactTicks * 30,
        endHeight: 96,
        slope: 8,
        startOffset: 128,
      },
      graphics,
    });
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
    // A partner who has died is no longer in the party: what was on its way to them lands on nobody.
    const { party } = ctx;
    for (const hit of this.hazards) {
      if (hit.tick !== ctx.tick) continue;
      switch (hit.kind) {
        case 'urnbomb':
          // All 910 impacts play at the marked tile even if the player dodges.
          ctx.tickEvents.emit({ type: VERZIK_IMPACT_AUDIO_EVENT, impact: 'urnbomb', position: hit.tile });
          for (const { id, position } of party) {
            if (chebyshevDistance(hit.tile, position) !== 0) continue;
            result.push({
              targetId: id,
              source: URNBOMB_SOURCE,
              attackType: 'range',
              baseDamage: URNBOMB_DAMAGE,
              prayerReduction: { type: 'reduce', value: 0.5 },
            });
          }
          break;
        case 'bounce': {
          const boss = ctx.world.getNpc(VERZIK_ACTOR_ID);
          const victim = party.find(({ id }) => id === hit.targetId);
          if (!boss?.alive || !victim?.actor.alive) break;
          this.knockBack(hit.tile, victim, ctx);
          result.push({
            targetId: victim.id,
            source: 'Verzik bounce',
            attackType: 'melee',
            baseDamage: hit.damage,
            prayerReduction: { type: 'bypass' },
          });
          break;
        }
        case 'lightning': {
          const recipient = party.find(({ id }) => id === hit.targetId);
          if (!recipient) break;
          // A:t42 plays the impact at the recipient's pre-move tile.
          ctx.tickEvents.emit({ type: VERZIK_IMPACT_AUDIO_EVENT, impact: 'lightning', position: recipient.position });
          if (recipient.actor.alive) result.push(this.landLightning(hit, recipient, ctx));
          break;
        }
        case 'lightning-on-her':
          this.strikeHer(ctx);
          break;
        case 'purple': {
          ctx.tickEvents.emit({ type: VERZIK_IMPACT_AUDIO_EVENT, impact: 'purple', position: hit.tile });
          for (const { id, position } of party) {
            const baseDamage = purpleDamage(hit.tile, position);
            if (baseDamage === undefined) continue;
            result.push({
              targetId: id,
              source: 'Verzik purple projectile',
              attackType: 'typeless',
              baseDamage,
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
              hp: athanatosHp(this.raidScale),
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
          if (!party.some(({ id }) => id === hit.targetId)) break;
          result.push({
            targetId: hit.targetId,
            source: BLOOD_SOURCE,
            attackType: 'magic',
            baseDamage: hit.damage,
            checkedPrayer: hit.checkedPrayer,
          });
      }
    }
    return result;
  }

  /** The bolt's hit on `recipient`: small if it goes on to someone else or to her, heavy where it stops. */
  private landLightning(
    bolt: LightningBolt,
    { id, actor, position, rollCombat }: EncounterPartyMember,
    ctx: EncounterContext,
  ): EnvironmentalDamage {
    const passes = this.passLightning(bolt, position, ctx);
    const alone = ctx.world.getPlayers().length === 1;
    const range = passes ? LIGHTNING_PASS_DAMAGE : alone ? SOLO_LIGHTNING_DAMAGE : LIGHTNING_FINAL_DAMAGE;
    // Apply the published 40% boots reduction to the observed solo roll.
    // https://oldschool.runescape.wiki/w/Insulated_boots
    const wearingInsulatedBoots = actor.equipment.boots === INSULATED_BOOTS;
    // The engine rolls the plain range as it lands and caps it at the previous tick's HP (its
    // tick-eat cap). The boots' rounded reduction is not a range, so only that roll is drawn here.
    const baseDamage = wearingInsulatedBoots ? Math.floor((resolveDamage(range, rollCombat) * 3) / 5) : range;
    return {
      targetId: id,
      source: 'Verzik lightning',
      attackType: 'typeless',
      baseDamage,
      hpAtCalculation: Math.min(bolt.hpCap ?? actor.vitals.hp, actor.vitals.hp),
    };
  }

  /**
   * Sends the bolt on from `from`, at random among the other players within range: to one it has not been to, or,
   * where her footprint lies on the way to them, into her, whether or not it has been to them. False if it stops.
   */
  private passLightning(bolt: LightningBolt, from: Coordinate, ctx: EncounterContext): boolean {
    const passed = [...bolt.passed, bolt.targetId];
    const boss = ctx.world.getNpc(VERZIK_ACTOR_ID);
    if (passed.length >= LIGHTNING_MAX_PLAYERS || !ctx.rollCombat) return false;
    const ways = livingPlayers(ctx)
      .filter(({ id, position }) => id !== bolt.targetId && chebyshevDistance(position, from) <= LIGHTNING_PASS_RANGE)
      .map((player) => ({ player, strike: boss?.alive ? lightningStrikeTile(from, player.position) : null }))
      .filter(({ player, strike }) => strike !== null || !passed.includes(player.id));
    if (ways.length === 0) return false;
    const { player, strike } = pickPlayer(ways, ctx.rollCombat);
    const flight = Math.max(1, Math.floor((2 * chebyshevDistance(from, strike ?? player.position)) / 3));
    const tick = ctx.tick + flight;
    this.hazards.push(
      strike === null ? { kind: 'lightning', targetId: player.id, passed, tick } : { kind: 'lightning-on-her', tick },
    );
    emitEncounterVisual(ctx.tickEvents, {
      animations: [],
      graphics: [],
      projectiles: [
        {
          spotAnimId: VERZIK_PHASE_TWO_SPOTS.lightning,
          sourcePosition: [from[0] + 0.5, from[1] + 0.5],
          target: strike === null ? actorVisualTarget(player.actor) : { kind: 'tile', position: strike },
          startDelayCycles: 0,
          endDelayCycles: flight * 30,
          startHeight: 96,
          endHeight: strike === null ? 96 : 260,
          slope: 32,
          startOffset: 0,
        },
      ],
    });
    return true;
  }

  private strikeHer(ctx: EncounterContext): void {
    const boss = ctx.world.getNpc(VERZIK_ACTOR_ID);
    if (!boss?.alive) return;
    ctx.tickEvents.emit({
      type: VERZIK_IMPACT_AUDIO_EVENT,
      impact: 'lightning',
      position: [...VERZIK_PHASE_TWO_CENTER],
    });
    ctx.applyNpcImpact?.({
      attackerId: boss.id,
      targetId: boss.id,
      attackKind: 'typeless',
      style: 'typeless',
      rolledDamage: LIGHTNING_VERZIK_DAMAGE,
      accuracySucceeded: true,
      sourceDeathPolicy: 'persist',
    });
  }

  onPlayerDamage(playerId: ActorId, source: string, baseDamage: number, prayedCorrectly: boolean | null): void {
    // The urn's line goes with an applied hit, lethal or not, never one a death earlier in the batch discarded.
    if (source === URNBOMB_SOURCE) this.players.of(playerId).ateUrnbomb = true;
    if (source !== BLOOD_SOURCE) return;
    // Mod Ash, 2020-07-20, via the Wiki strategy guide. The heal uses half the
    // prayer-adjusted roll even though protection blocks the player's entire hit.
    this.bloodHealing += Math.floor(baseDamage / (prayedCorrectly ? 4 : 2));
  }

  prepareNpcBand(ctx: EncounterContext): void {
    // Right after this tick's hazard batch.
    for (const { id } of ctx.world.getPlayers()) {
      const player = this.players.of(id);
      if (player.ateUrnbomb) emitVerzikMistake(ctx.tickEvents, id, 'bomb');
      player.ateUrnbomb = false;
    }
    // E:t132 drops below the red threshold during the bounce turn. The first
    // Matomenos windup is the next slot at t136, as in the other first summons.
    const boss = ctx.world.getNpc(VERZIK_ACTOR_ID);
    this.belowRedThresholdAtStart = boss !== null && boss.vitals.hp <= phaseTwoRedsHp(boss.vitals.maxHp);
    this.reds = this.reds.filter(({ id, exitAnimationAt }) => {
      const red = ctx.world.getNpc(id);
      const animationTick = exitAnimationAt ?? red?.deathAnimationTick;
      if (!red || animationTick == null || ctx.tick < animationTick + RED_DEATH_RETENTION) return true;
      ctx.despawnNpc(id);
      return false;
    });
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
    for (const hit of this.hazards) {
      if (hit.kind !== 'lightning' || hit.tick !== ctx.tick + 1) continue;
      // The footage shows a 2 splat when eating from 2 HP at impact. Use the
      // previous tick's HP as the cap for a landing-tick eat.
      // https://www.youtube.com/watch?v=DfWGqABnUmQ&t=5573s
      hit.hpCap = ctx.world.getPlayerById(hit.targetId)?.vitals.hp;
    }
    const boss = ctx.world.getNpc(VERZIK_ACTOR_ID);
    if (this.bloodHealing > 0) {
      applyNpcHealing(boss, this.bloodHealing, ctx.tickEvents);
      this.bloodHealing = 0;
    }
    for (const state of this.reds) {
      const red = ctx.world.getNpc(state.id);
      if (red?.alive && boss?.alive && ctx.tick === (red.spawnTick ?? 0) + RED_ABSORB_DELAY) {
        applyNpcHealing(boss, red.vitals.hp, ctx.tickEvents);
        emitNyloTransfer(red, boss, 'heal', ctx);
        this.startMatomenosExit(state, red, ctx.tick);
      }
      if (red?.alive && ctx.tick === state.exitAnimationAt) emitVerzikCue(ctx, red, 'absorb');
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
    for (const state of this.reds) {
      const red = ctx.world.getNpc(state.id);
      if (!red?.alive || state.exitAnimationAt !== null) continue;
      // A:t302–304 and G:t251–253 dismiss the living adds with no healing transfer.
      if (this.startMatomenosExit(state, red, defeatTick) <= ctx.tick) emitVerzikCue(ctx, red, 'absorb');
    }
    ctx.despawnNpc(PURPLE_ID);
  }

  private startMatomenosExit(state: Matomenos, red: NpcActor, tick: number): number {
    // A:t240–284 shows the transfer on +40 and the two death clips on +41 and +42.
    // B:t179–184 shows the same three-tick movement floor and two-tick removal on a kill.
    beginAddExit(red);
    state.exitAnimationAt = queuedDeathAnimationTick(tick, red.lastStepTick);
    return state.exitAnimationAt;
  }

  private knockBack(tile: Coordinate, victim: EncounterPartyMember, ctx: EncounterContext): void {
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
    victim.forceMove(position, { sequenceId: VERZIK_BOUNCE_PLAYER_SEQ_ID });
    emitVerzikMistake(ctx.tickEvents, victim.id, 'bounce');
    const player = ctx.world.getPlayerById(victim.id);
    if (player) player.facing = targetFacing;
    // A:t61/63 ate during recovery. Attacks resume at reaction +4 (windup +5): 17 Blert.io victims
    // attack then and none earlier, e.g. ff196fc1-fefe-4c13-8656-67d28890e2e2 t470/471/475.
    this.players.of(victim.id).stunUntil = ctx.tick + 4;
    // In A:t21–27, walk clicks on +5 leave the player on the marked tile. D:t49–56 steps away at +6,
    // and all 25 Blert.io solo victims first move at windup +7 or later.
    victim.bindMovementUntil(ctx.tick + 6);
  }

  private recordAttack(boss: NpcActor, tick: number): void {
    boss.combat.lastAttackTick = tick;
    this.attacksUntilPurple = Math.max(0, this.attacksUntilPurple - 1);
  }

  /** One projectile of hers at the player on `tile`, whom she turns to. */
  private cast(
    boss: NpcActor,
    ctx: EncounterContext,
    tile: Coordinate,
    {
      projectile,
      graphics = [],
    }: {
      readonly projectile: Omit<NpcProjectileCue, 'sourcePosition' | 'startDelayCycles' | 'startHeight'>;
      readonly graphics?: readonly EncounterGraphicCue[];
    },
  ): void {
    this.recordAttack(boss, ctx.tick);
    faceTile(boss, tile);
    emitVerzikCue(ctx, boss, 'urnbomb', {
      projectiles: [
        { ...projectile, sourcePosition: npcProjectileSource(boss), startDelayCycles: 21, startHeight: 280 },
      ],
      graphics,
    });
  }
}
