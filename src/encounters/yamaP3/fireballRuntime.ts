import type { ActorId } from '../../core/actors/types';
import type { EncounterContext, EnvironmentalDamage } from '../../core/encounters/types';
import { eventOwner, PLAYER_ACTOR_ID } from '../../core/players/playerIds';
import { type Coordinate, EventType, type MechanicsConfig, type TickNumber } from '../../types/simulation';
import * as constants from './constants';
import type { ResolvedYamaEncounterConfig } from './contractConfig';
import * as fireball from './fireball';
import { type FireballHazardContext, resolveFireballHazards } from './fireballHazards';
import { type YamaPlayer, yamaBurstLinesOf, yamaPracticeSide } from './players';
import type { YamaVisuals } from './snapshot';
import { allCrashes, crashesOf, publishedCrashId, type YamaFireballState } from './state';

const FIREBALL_LATCH_RETAINED_BURSTS = 6;

type MechanicsInput = { readonly mechanics: Readonly<Partial<MechanicsConfig>> };
type ManualBurstInput = MechanicsInput & { readonly tick: number };
type PlayersInput = { readonly players: readonly YamaPlayer[] };
type PostTickInput = MechanicsInput &
  PlayersInput & {
    readonly beatInfo: constants.YamaBeatInfo;
    readonly didMeleeThisTick: boolean;
  };
type HazardInput = MechanicsInput &
  PlayersInput & {
    readonly damages: EnvironmentalDamage[];
    readonly waveHitsDue: readonly EnvironmentalDamage[];
  };
type VisualInput = MechanicsInput & { readonly tick: TickNumber; readonly defeated: boolean };
type FireballPostTickContext = Pick<EncounterContext, 'tick' | 'tickEvents' | 'logEvent'>;
type ActivePhasesInput = {
  readonly tick: number;
  readonly scheduledEnabled: boolean;
  /** The user's lines of a burst. */
  readonly linesOf: (globalBurstIndex: number) => fireball.FireballBurstLines;
  /** Whose sets: the schedule is shared, and the lines are each player's own. */
  readonly playerId: ActorId;
};

/**
 * Yama's Shadow Crash. One schedule calls every burst, and each player then gets a set of their own on
 * it: aimed at their tile, on lines that cross the other's, and landing on them alone.
 */
export class YamaFireballRuntime {
  constructor(
    private readonly sourceActorId: string,
    private readonly attackPattern: ResolvedYamaEncounterConfig['attackPattern'],
    private readonly damage: EnvironmentalDamage['baseDamage'],
    private readonly allowDuoSide: boolean,
  ) {}

  spawnManualBurst(state: YamaFireballState, input: ManualBurstInput): void {
    const lines = this.usersLines(state, input.mechanics, state.manualBurstCount++);
    for (let setIndex = 0; setIndex < constants.FIREBALL_SET_OFFSETS.length; setIndex++) {
      const startTick = input.tick + constants.MANUAL_FIREBALL_LEAD_TICKS + constants.FIREBALL_SET_OFFSETS[setIndex];
      const instanceId = -++state.manualNextId;
      state.manual.set(instanceId, { startTick, setIndex, lines });
      state.registeredIds.add(instanceId);
    }
  }

  processPostTick(state: YamaFireballState, ctx: FireballPostTickContext, input: PostTickInput): boolean {
    const scheduledEnabled = input.mechanics.fireballs === true;
    const eligible =
      scheduledEnabled && input.beatInfo.isBeat && input.beatInfo.isFireballBeat && !input.didMeleeThisTick;
    if (eligible) this.registerBurst(state, input.beatInfo, input.mechanics);
    this.emitDueSpawnEvents(state, ctx);
    if (scheduledEnabled || state.manual.size > 0) {
      const linesOf = this.latchedLines(state, input.mechanics);
      for (const player of input.players) {
        this.capturePositions(state, ctx, player, {
          tick: ctx.tick + 1,
          scheduledEnabled,
          linesOf,
          playerId: player.id,
        });
      }
    }
    this.expireManual(state, ctx.tick);
    return eligible && input.beatInfo.fireballBeatKind === 'snap';
  }

  /** Nothing resolves once the user is dead, which ends the run. */
  resolveHazards(state: YamaFireballState, ctx: FireballHazardContext, input: HazardInput): void {
    if (!input.players.some(({ id, actor }) => id === PLAYER_ACTOR_ID && actor.alive)) return;
    const linesOf = this.latchedLines(state, input.mechanics);
    for (const [playerId, crashes] of allCrashes(state)) {
      resolveFireballHazards(crashes, {
        ctx,
        ownerId: playerId,
        player: input.players.find(({ id }) => id === playerId) ?? null,
        activePhases: this.activePhases(state, {
          tick: ctx.tick,
          scheduledEnabled: input.mechanics.fireballs === true,
          linesOf,
          playerId,
        }),
        sourceActorId: this.sourceActorId,
        damage: this.damage,
        damages: input.damages,
        waveHitsDue: input.waveHitsDue,
      });
    }
  }

  buildVisuals(state: YamaFireballState, input: VisualInput): YamaVisuals {
    if (input.defeated) return this.inactiveVisuals();
    const linesOf = this.latchedLines(state, input.mechanics);
    const fireballStates = allCrashes(state).flatMap(([playerId, crashes]) =>
      this.activePhases(state, {
        tick: input.tick,
        scheduledEnabled: input.mechanics.fireballs === true,
        linesOf,
        playerId,
      }).flatMap((phase) => {
        const centerPosition = crashes.startPositions.get(phase.instanceId);
        return centerPosition
          ? [
              {
                active: true,
                phaseIndex: publishedCrashId(crashes, phase.instanceId),
                centerPosition,
                angle: phase.angle,
                ticksIntoPhase: input.tick - phase.startTick,
                ...(playerId === PLAYER_ACTOR_ID ? {} : { targetId: playerId }),
              },
            ]
          : [];
      }),
    );
    return {
      fireballState: fireballStates[0] ?? this.inactiveVisuals().fireballState,
      fireballStates,
    };
  }

  clearForDefeat(state: YamaFireballState): void {
    state.startPositions.clear();
    state.pendingSpawnEvents.length = 0;
    state.impactDealt.clear();
    state.impactEmitted.clear();
    state.explosionDealt.clear();
    state.registeredIds.clear();
    state.burstLines.clear();
    state.perfectDodgeTriggered.clear();
    state.shadowWaveImmunityTick = null;
    state.partners.clear();
    state.manual.clear();
    state.manualNextId = 0;
    state.manualBurstCount = 0;
  }

  /** The user's lines of burst `burstIndex`, by the practice settings as they stand. */
  private usersLines(
    { seed }: YamaFireballState,
    mechanics: Readonly<Partial<MechanicsConfig>>,
    burstIndex: number,
  ): fireball.FireballBurstLines {
    const start = constants.isYamaFireballStart(mechanics.fireballStart) ? mechanics.fireballStart : 'random';
    return {
      start: constants.getFireballBurstStartsVertical(burstIndex, seed, start) ? 'vertical' : 'horizontal',
      // Contracts are solo even when a saved setup selects Player 2.
      side: this.allowDuoSide ? yamaPracticeSide(mechanics) : 'player1',
    };
  }

  private latchedLines(
    state: YamaFireballState,
    mechanics: Readonly<Partial<MechanicsConfig>>,
  ): ActivePhasesInput['linesOf'] {
    return (burstIndex) => state.burstLines.get(burstIndex) ?? this.usersLines(state, mechanics, burstIndex);
  }

  private activePhases(state: YamaFireballState, input: ActivePhasesInput): fireball.FireballPhaseInfo[] {
    const { tick, playerId, linesOf } = input;
    return [
      ...(input.scheduledEnabled
        ? fireball.getFireballPhasesForTick(tick, state.seed, this.attackPattern, (burstIndex) =>
            yamaBurstLinesOf(playerId, linesOf(burstIndex)),
          )
        : []),
      ...this.activeManualPhases(state, tick, playerId),
    ];
  }

  private activeManualPhases(state: YamaFireballState, tick: number, playerId: ActorId): fireball.FireballPhaseInfo[] {
    const phases: fireball.FireballPhaseInfo[] = [];
    for (const [instanceId, { startTick, setIndex, lines }] of state.manual) {
      const endTick = startTick + constants.FIREBALL_SET_DURATION - 1;
      if (tick < startTick || tick > endTick) continue;
      const { start, side } = yamaBurstLinesOf(playerId, lines);
      // Pinned to the axis it opens on, the sequence takes nothing from the burst's number or the seed.
      phases.push({
        startTick,
        endTick,
        angle: constants.getFireballAngle(0, setIndex, state.seed, start, side),
        instanceId,
      });
    }
    return phases;
  }

  private registerBurst(
    state: YamaFireballState,
    beatInfo: constants.YamaBeatInfo,
    mechanics: Readonly<Partial<MechanicsConfig>>,
  ): void {
    const fireballBeats = this.attackPattern.fireballBeats;
    const cycleNumber = Math.floor(beatInfo.globalBeatOrdinal / this.attackPattern.beatsPerCycle);
    if (cycleNumber < 0) return;
    const burstIndex = fireballBeats.indexOf(beatInfo.beatIndex);
    if (burstIndex === -1) return;
    const globalBurstIndex = cycleNumber * fireballBeats.length + burstIndex;
    for (const index of state.burstLines.keys()) {
      if (index <= globalBurstIndex - FIREBALL_LATCH_RETAINED_BURSTS) state.burstLines.delete(index);
    }
    state.burstLines.set(globalBurstIndex, this.usersLines(state, mechanics, globalBurstIndex));
    for (let setIndex = 0; setIndex < constants.FIREBALL_SET_OFFSETS.length; setIndex++) {
      state.registeredIds.add(constants.getFireballInstanceId(cycleNumber, burstIndex, setIndex));
    }
  }

  private capturePositions(
    state: YamaFireballState,
    ctx: FireballPostTickContext,
    player: YamaPlayer,
    input: ActivePhasesInput,
  ): void {
    const crashes = crashesOf(state, player.id);
    for (const phase of this.activePhases(state, input)) {
      if (phase.startTick !== input.tick || crashes.startPositions.has(phase.instanceId)) continue;
      if (!state.registeredIds.has(phase.instanceId)) continue;
      const center = [...player.position] as Coordinate;
      crashes.startPositions.set(phase.instanceId, center);
      // The event log is the user's own.
      if (player.id === PLAYER_ACTOR_ID) {
        ctx.logEvent({
          tick: phase.startTick,
          type: EventType.FIREBALL_SPAWN,
          phaseIndex: phase.instanceId,
          centerPosition: center,
          angle: phase.angle,
        });
      }
      crashes.pendingSpawnEvents.push({ startTick: phase.startTick, instanceId: phase.instanceId, center });
    }
  }

  private emitDueSpawnEvents(state: YamaFireballState, ctx: FireballPostTickContext): void {
    for (const [playerId, crashes] of allCrashes(state)) {
      const pending = crashes.pendingSpawnEvents;
      if (pending.length === 0) continue;
      crashes.pendingSpawnEvents = pending.filter((entry) => entry.startTick > ctx.tick);
      for (const entry of pending) {
        if (entry.startTick !== ctx.tick) continue;
        ctx.tickEvents.emit({
          type: 'fireball_spawned',
          sourceId: this.sourceActorId,
          targetPosition: entry.center,
          fireballIndex: publishedCrashId(crashes, entry.instanceId),
          ...eventOwner(playerId),
        });
      }
    }
  }

  private expireManual(state: YamaFireballState, tick: number): void {
    for (const [instanceId, fireball] of state.manual) {
      if (tick <= fireball.startTick + constants.FIREBALL_SET_DURATION - 1) continue;
      state.manual.delete(instanceId);
      state.registeredIds.delete(instanceId);
      for (const [, crashes] of allCrashes(state)) {
        crashes.startPositions.delete(instanceId);
        crashes.impactDealt.delete(instanceId);
        crashes.impactEmitted.delete(instanceId);
        crashes.explosionDealt.delete(instanceId);
        crashes.perfectDodgeTriggered.delete(instanceId);
      }
    }
  }

  private inactiveVisuals(): YamaVisuals {
    return {
      fireballState: { active: false, phaseIndex: null, centerPosition: null, angle: null, ticksIntoPhase: 0 },
      fireballStates: [],
    };
  }
}
