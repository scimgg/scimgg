import type { Coordinate } from '../../types/simulation';
import { canInitiateAttackOnNpc, isOwnedNpc, type NpcActor } from '../actors/NpcActor';
import type { ActorId } from '../actors/types';
import type { AttackKind } from '../combat/attackTypes';
import { PLAYER_ACTOR_ID } from '../combat/CombatSystem';
import { calculateProjectileEndTime } from '../combat/hitDelay';
import { hasNpcAttackReach, npcProjectileHitDelay, projectileDistance } from '../combat/npcAttackRequest';
import { contextDecisions, uniformOptions } from '../decisionRandom';
import type { NpcAttackRequest, NpcMovementRequest } from '../encounters/types';
import { type EncounterVisualBatch, encounterVisual, type NpcVisualTarget } from '../events/encounterVisual';
import type { EmittableGameEvent } from '../events/TickEvents';
import { standardNpcCombatMove } from '../npcCombatMovement';
import { canReceiveNewAttack } from '../npcDeath';
import { canNpcTakeStep } from '../npcMovementCollision';
import { npcFootprintsOverlap } from '../npcOccupancy';
import { findNpcReachRoute } from '../npcRouteFinding';
import type { NpcDefinitionContext } from '../npcs/types';
import type { WorldState } from '../WorldState';
import {
  type ThrallState,
  thrallAttackSeqId,
  thrallBaseAttackRange,
  thrallDamageType,
  thrallDefinition,
  thrallGraveMessage,
  thrallVariantOf,
} from './thrall';
import {
  THRALL_ATTACK_CLIP,
  THRALL_ATTACK_SPEED,
  THRALL_COMBAT_WINDOW_TICKS,
  THRALL_KIND_VISUALS,
  THRALL_WANDER_CHANCE,
  THRALL_WANDER_RADIUS,
  type ThrallKind,
  type ThrallVariant,
} from './thrallData';

export type ThrallTurnContext = NpcDefinitionContext;

export interface ThrallTurnResult {
  readonly movement: NpcMovementRequest[];
  readonly attack: NpcAttackRequest | null;
  /** The thrall's time is up: the engine removes it this turn. */
  readonly despawn: boolean;
}

export type ThrallDespawnReason = 'recast' | 'timeout' | 'owner-died';

/** What the system needs from the engine that owns it. */
export interface ThrallSystemHost {
  readonly world: WorldState;
  /** The engine's own removal (OSRS `del`): no death, no `actor_died`, no death clip. */
  despawnNpc(npcId: ActorId): void;
  emit(event: EmittableGameEvent): void;
  /** False when the encounter's `validateAttack` refuses an attack of `attackKind` on `targetId`. */
  encounterAllowsAttack(attackKind: AttackKind, targetId: ActorId): boolean;
  /** What a thrall hit launched now would deal to `target` by the encounter's own rule, changing nothing. */
  projectHitDamage(
    target: NpcActor,
    hit: Pick<NpcAttackRequest, 'style' | 'attackKind' | 'impactDelayTicks'> & { readonly damage: number },
  ): number;
}

interface GraveNotice {
  readonly tick: number;
  readonly message: string;
}

/** Thrall attacks take the style's usual kind (`CombatSystem.defaultAttackKindForStyle`); no capture names one. */
const ATTACK_KIND: Readonly<Record<NpcAttackRequest['style'], AttackKind>> = {
  magic: 'magic_fire',
  range: 'range_arrow',
  melee: 'melee_crush',
  typeless: 'typeless',
};

/**
 * Runs the player's thrall: it takes the player's target once the player attacks, paths into range, and attacks every 4 ticks while the player's last attack is within the combat window. Its hits are the player's (`creditedToId`). The engine calls {@link runTurn} in the thrall's NPC turn and applies the result.
 */
export class ThrallSystem {
  private notices: GraveNotice[] = [];

  constructor(private readonly host: ThrallSystemHost) {}

  /** The player started an attack: every thrall of theirs takes its target. */
  onPlayerAttackStarted(targetId: ActorId, tick: number): void {
    for (const thrall of this.thralls()) {
      const state = thrall.state;
      state.lastPlayerAttackTick = tick;
      state.playerTargetId = targetId;
    }
  }

  /** Every thrall drops the player's target and waits, out of combat, for the player's next attack. */
  forgetPlayerTargets(): void {
    for (const thrall of this.thralls()) {
      const state = thrall.state;
      state.playerTargetId = null;
      state.lastPlayerAttackTick = null;
    }
  }

  runTurn(thrall: NpcActor<ThrallState>, ctx: ThrallTurnContext): ThrallTurnResult {
    const state = thrallDefinition.getState(thrall);
    if (!state) throw new TypeError(`'${thrall.id}' is not a thrall`);
    const idle: ThrallTurnResult = { movement: [], attack: null, despawn: false };
    // Its time is up: the engine removes it with `despawnAll('timeout')`.
    if (ctx.tick >= state.expiresTick) return { ...idle, despawn: true };
    const owner = this.host.world.getPlayer();
    // Its spawn seq holds it in place (THRALL_SPAWN_SEQ_TICKS).
    if (ctx.tick < state.firstAttackTick) return idle;
    const variant = thrallVariantOf(state);
    const target = owner?.alive ? this.combatTarget(state, variant, ctx.tick) : null;
    // A detour leads to the target it was found for.
    if (thrall.combat.targetId !== (target?.id ?? null)) state.detour = null;
    thrall.combat.targetId = target?.id ?? null;
    // It wanders only once the player's fighting is over: inside the combat window it waits on a target it cannot reach yet (submerged, attack-locked).
    if (!target) return inCombatWindow(state, ctx.tick) ? idle : { ...idle, movement: wanderStep(thrall, state, ctx) };
    state.wanderTo = null;

    const movement = pursuitStep(thrall, state, target, variant.kind, ctx);
    const position = movement.at(-1)?.path.at(-1) ?? thrall.position;
    if (
      ctx.tick < thrall.combat.nextActionTick ||
      !canReceiveNewAttack(target) ||
      !canAttackFrom(thrall, variant.kind, position, target)
    ) {
      return { ...idle, movement };
    }

    // /w/Thrall: always hits, ignoring accuracy and armour, for 0 up to its max hit.
    const rolledDamage = contextDecisions(ctx).int(
      { site: 'thrall.attack.damage', tick: ctx.tick, actorId: thrall.id, targetId: target.id },
      0,
      variant.maxHit,
    );
    // Policy: it still attacks an immune target, for 0, as it does the Doom of Mokhaiotl's shielded form.
    const immune = target.formulaStats?.immuneToThralls === true;
    const visuals = THRALL_KIND_VISUALS[variant.kind];
    const style = thrallDamageType(variant);
    const impactDelayTicks = visuals.projectileTiming
      ? npcProjectileHitDelay({ ...thrall, position }, target, visuals.projectileTiming)
      : (visuals.impactDelayTicks ?? 1);
    const delivery = { style, attackKind: ATTACK_KIND[style], impactDelayTicks };
    // The mean of a uniform, always-accurate 0..max roll (/w/Thrall) as the target takes it, so the HUD's expected
    // rate stays unbiased.
    let total = 0;
    for (let damage = 0; damage <= variant.maxHit && !immune; damage++) {
      total += this.host.projectHitDamage(target, { ...delivery, damage });
    }
    thrall.combat.nextActionTick = ctx.tick + THRALL_ATTACK_SPEED;
    return {
      movement,
      attack: {
        attackerId: thrall.id,
        targetId: target.id,
        ...delivery,
        rolledDamage: immune ? 0 : rolledDamage,
        accuracySucceeded: true,
        // A launched thrall hit lands even if the thrall times out first (design: Attribution).
        sourceDeathPolicy: 'persist',
        creditedToId: PLAYER_ACTOR_ID,
        expectedHit: total / (variant.maxHit + 1),
        attackCycle: { launchTick: ctx.tick, intervalTicks: THRALL_ATTACK_SPEED },
      },
      despawn: false,
    };
  }

  /**
   * Presents an attack the engine committed: its clip (none straight after the spawn seq, {@link thrallAttackSeqId}), projectile and impact graphic as one `encounter_visual` batch, and a `thrall_attack` for its sounds. Launched from the thrall's tile after this turn's movement.
   */
  announceAttack(thrall: NpcActor<ThrallState>, target: NpcActor, tick: number): void {
    const state = thrallDefinition.getState(thrall);
    if (!state) throw new TypeError(`'${thrall.id}' is not a thrall`);
    const kind = thrallVariantOf(state).kind;
    const visuals = THRALL_KIND_VISUALS[kind];
    const arrivalCycles = visuals.projectileTiming
      ? calculateProjectileEndTime(visuals.projectileTiming, projectileDistance(thrall, target))
      : undefined;
    const aimed: NpcVisualTarget = {
      kind: 'actor',
      actorId: target.id,
      size: target.size,
      position: [...target.position],
    };
    const batch: EncounterVisualBatch = {
      animations:
        thrallAttackSeqId(state, tick) === null
          ? []
          : [{ actorId: thrall.id, clipId: THRALL_ATTACK_CLIP, delayCycles: 0 }],
      projectiles:
        visuals.projectileId === null ||
        !visuals.projectileTiming ||
        !visuals.projectileArc ||
        arrivalCycles === undefined
          ? []
          : [
              {
                spotAnimId: visuals.projectileId,
                // The center of the thrall's center tile, as `npcProjectileSource` (src/npcs/projectileCue.ts) places any NPC's launch.
                sourcePosition: [
                  thrall.position[0] + Math.floor(thrall.size / 2) + 0.5,
                  thrall.position[1] + Math.floor(thrall.size / 2) + 0.5,
                ],
                target: aimed,
                startDelayCycles: Math.min(visuals.projectileTiming.delay, arrivalCycles),
                endDelayCycles: arrivalCycles,
                slope: visuals.projectileArc.slope,
                startOffset: visuals.projectileTiming.progress,
                startHeight: visuals.projectileArc.startHeight,
                endHeight: visuals.projectileArc.endHeight,
              },
            ],
      graphics:
        visuals.impactSpotAnimId === null || visuals.impactHeight === null || arrivalCycles === undefined
          ? []
          : [
              {
                spotAnimId: visuals.impactSpotAnimId,
                target: aimed,
                delayCycles: arrivalCycles,
                height: visuals.impactHeight,
              },
            ],
    };
    if (batch.animations.length > 0 || batch.projectiles.length > 0 || batch.graphics.length > 0) {
      this.host.emit(encounterVisual(batch));
    }
    this.host.emit({
      type: 'thrall_attack',
      sourceId: thrall.id,
      targetId: target.id,
      kind,
      sourcePosition: [...thrall.position],
      targetPosition: [...target.position],
      ...(arrivalCycles === undefined ? {} : { projectileArrivalCycles: arrivalCycles }),
    });
  }

  /** Sends the grave messages due on `tick`. */
  releaseNotices(tick: number): void {
    const due = this.notices.filter((notice) => notice.tick <= tick);
    if (due.length === 0) return;
    this.notices = this.notices.filter((notice) => notice.tick > tick);
    for (const notice of due) this.sendGraveNotice(notice.message, true);
  }

  /**
   * Removes every thrall of the player's. A recast sends the grave message at once (its own cast plays the sound); a timeout sends it with the sound a tick later; the owner's death sends nothing.
   */
  despawnAll(reason: ThrallDespawnReason): void {
    for (const thrall of this.thralls()) {
      const variant = thrallVariantOf(thrall.state);
      this.host.despawnNpc(thrall.id);
      if (reason === 'recast') this.sendGraveNotice(thrallGraveMessage(variant), false);
      if (reason === 'timeout') {
        this.notices.push({ tick: this.host.world.tick + 1, message: thrallGraveMessage(variant) });
      }
    }
  }

  /** The run ends: its thralls leave with no `actor_despawned` (the reset would flush it into the new run's opening events) and their pending grave notices are dropped. */
  reset(): void {
    this.notices = [];
    for (const thrall of this.thralls()) this.host.world.removeActor(thrall.id);
  }

  private sendGraveNotice(message: string, withSound: boolean): void {
    this.host.emit({ type: 'game_message', kind: 'game', segments: [{ text: message }] });
    if (withSound) this.host.emit({ type: 'status_effect_expired', effect: 'thrall' });
  }

  private thralls() {
    return this.host.world.getOwnedNpcs(PLAYER_ACTOR_ID).filter(thrallDefinition.isActor);
  }

  /**
   * The player's target while their last attack is within the combat window, the player could start an attack on it (`canInitiateAttackOnNpc`: not submerged, untargetable or attack-locked), and the encounter allows the thrall's own attack kind on it (`validateAttack`, whatever the player's own attack was); otherwise the thrall idles.
   */
  private combatTarget(state: ThrallState, variant: ThrallVariant, tick: number): NpcActor | null {
    const { playerTargetId } = state;
    if (playerTargetId === null || !inCombatWindow(state, tick)) return null;
    const target = this.host.world.getNpc(playerTargetId);
    if (!target?.alive || isOwnedNpc(target) || !canInitiateAttackOnNpc(target, tick)) return null;
    return this.host.encounterAllowsAttack(ATTACK_KIND[thrallDamageType(variant)], target.id) ? target : null;
  }
}

/** Whether the player's latest attack is within the thrall's combat window. */
function inCombatWindow(state: Pick<ThrallState, 'lastPlayerAttackTick'>, tick: number): boolean {
  return state.lastPlayerAttackTick !== null && tick - state.lastPlayerAttackTick <= THRALL_COMBAT_WINDOW_TICKS;
}

/**
 * Out of combat a thrall wanders near the tile it rose on: while standing still within `THRALL_WANDER_RADIUS` of it, it sets off, with `THRALL_WANDER_CHANCE` a tick, for a random tile within that radius of it, then walks there a tile a tick, diagonally first. A blocked step ends the walk. Left further away by a chase, it stands where it is and does not walk back.
 */
function wanderStep(thrall: NpcActor<ThrallState>, state: ThrallState, ctx: ThrallTurnContext): NpcMovementRequest[] {
  const decisions = contextDecisions(ctx);
  const [x, y] = thrall.position;
  if (!state.wanderTo) {
    const [hx, hy] = state.homeTile;
    if (Math.max(Math.abs(x - hx), Math.abs(y - hy)) > THRALL_WANDER_RADIUS) return [];
    if (!decisions.chance({ site: 'thrall.wander.start', tick: ctx.tick, actorId: thrall.id }, THRALL_WANDER_CHANCE)) {
      return [];
    }
    const tiles: Coordinate[] = [];
    for (let dy = -THRALL_WANDER_RADIUS; dy <= THRALL_WANDER_RADIUS; dy++) {
      for (let dx = -THRALL_WANDER_RADIUS; dx <= THRALL_WANDER_RADIUS; dx++) {
        if (hx + dx !== x || hy + dy !== y) tiles.push([hx + dx, hy + dy]);
      }
    }
    state.wanderTo = decisions.choose(
      { site: 'thrall.wander.destination', tick: ctx.tick, actorId: thrall.id },
      uniformOptions(tiles),
    );
  }
  const [tx, ty] = state.wanderTo;
  const sx = Math.sign(tx - x);
  const sy = Math.sign(ty - y);
  const candidates: Coordinate[] = [[x + sx, y + sy]];
  if (sx !== 0 && sy !== 0) candidates.push([x + sx, y], [x, y + sy]);
  const step = candidates.find((candidate) =>
    canNpcTakeStep(thrall.position, candidate, { width: thrall.size, height: thrall.size }),
  );
  if (!step || (step[0] === tx && step[1] === ty)) state.wanderTo = null;
  return step ? [{ npcId: thrall.id, path: [step] }] : [];
}

/** The attack's own reach test from `position`: its range there, the target's whole footprint and NPC line of sight. */
function canAttackFrom(
  thrall: NpcActor<ThrallState>,
  kind: ThrallKind,
  position: Coordinate,
  target: NpcActor,
): boolean {
  return hasNpcAttackReach(
    { position, size: thrall.size, combat: thrall.combat },
    target,
    thrallAttackRange(kind, position, target),
  );
}

/**
 * One step toward a tile it can attack `target` from. The hostile NPCs' direct step comes first; once that is blocked short of reach, a breadth-first route to the nearest such tile (/w/Thrall § Changes: thralls path around obstacles), followed on later turns while it still ends in reach, so the thrall does not fall back to the direct step and walk back into the obstacle. It walks through other NPCs (`passThruNpcs`) but never onto its target or through walls.
 */
function pursuitStep(
  thrall: NpcActor<ThrallState>,
  state: ThrallState,
  target: NpcActor,
  kind: ThrallKind,
  ctx: ThrallTurnContext,
): NpcMovementRequest[] {
  thrall.combat.attackRange = thrallAttackRange(kind, thrall.position, target);
  if (canAttackFrom(thrall, kind, thrall.position, target)) {
    state.detour = null;
    return [];
  }
  // Standing on its target: the hostile NPCs' step off it.
  if (npcFootprintsOverlap(thrall, target)) {
    state.detour = null;
    return standardNpcCombatMove(thrall, ctx);
  }
  if (state.detour === null) {
    const direct = standardNpcCombatMove(thrall, ctx);
    if (direct.length > 0) return direct;
  }
  const canOccupy = (southWest: Coordinate, size: number): boolean =>
    !npcFootprintsOverlap({ position: southWest, size }, target);
  const footprint = { width: thrall.size, height: thrall.size };
  const kept = state.detour;
  const keepDetour =
    kept !== null &&
    kept.length > 0 &&
    canOccupy(kept[0], thrall.size) &&
    canNpcTakeStep(thrall.position, kept[0], footprint) &&
    canAttackFrom(thrall, kind, kept[kept.length - 1], target);
  let steps = keepDetour ? kept : null;
  if (steps === null) {
    const route = findNpcReachRoute({
      source: thrall.position,
      size: thrall.size,
      canOccupy,
      arrived: (southWest) => canAttackFrom(thrall, kind, southWest, target),
    });
    steps = route.kind === 'exact' && route.steps.length > 0 ? route.steps : null;
  }
  if (steps === null) {
    state.detour = null;
    return [];
  }
  const [next, ...rest] = steps;
  state.detour = rest.length > 0 ? rest : null;
  return [{ npcId: thrall.id, path: [next] }];
}

/**
 * /w/Thrall: a ghost or skeleton attacks from 6 tiles, or 5 from the target's south or west side. Read here as the distance along an axis on which the thrall is south or west of the target counting one tile more, so the side that sets the distance decides the range (an inference: the wiki gives only the two numbers).
 */
export function thrallAttackRange(
  kind: ThrallKind,
  position: Coordinate,
  target: Pick<NpcActor, 'position' | 'size'>,
): number {
  const range = thrallBaseAttackRange(kind);
  if (range <= 1) return range;
  const [x, y] = position;
  const [tx, ty] = target.position;
  const far = tx + target.size - 1;
  const top = ty + target.size - 1;
  const dx = x < tx ? tx - x : Math.max(0, x - far);
  const dy = y < ty ? ty - y : Math.max(0, y - top);
  const westOrSouth = (x < tx && dx >= dy) || (y < ty && dy >= dx);
  return westOrSouth ? range - 1 : range;
}
