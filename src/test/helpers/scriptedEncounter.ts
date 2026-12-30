import type { NpcActor } from '../../core/actors/NpcActor';
import type { ActorId } from '../../core/actors/types';
import type { EncounterOutcome } from '../../core/encounters/outcome';
import type {
  EncounterContext,
  EncounterEngineRules,
  EncounterLocInteraction,
  EncounterLocInteractionTarget,
  EncounterNpcDefeat,
  EncounterNpcInteraction,
  EncounterPlayerAttackInfo,
  EncounterPlayerAttackStartedInfo,
  EncounterTickResult,
  EnvironmentalDamage,
  NpcAttackRequest,
} from '../../core/encounters/types';
import { LobbyEncounter } from '../../encounters/lobby/LobbyEncounter';
import type { Coordinate } from '../../types/simulation';

type DamageHook = ((ctx: EncounterContext) => readonly EnvironmentalDamage[]) | ((ctx: EncounterContext) => void);

/** What the fight does on one tick, by the hook it does it in. */
export interface ScriptedTick {
  readonly hazards?: DamageHook;
  readonly npcBand?: (ctx: EncounterContext) => void;
  readonly npcAttacks?: (npc: NpcActor, ctx: EncounterContext) => readonly NpcAttackRequest[];
  readonly bandEnd?: DamageHook;
  readonly postTick?: DamageHook;
}

export interface EncounterScript {
  readonly npcs?: readonly NpcActor[];
  readonly rules?: EncounterEngineRules;
  readonly ticks?: Readonly<Record<number, ScriptedTick>>;
  readonly locs?: readonly EncounterLocInteractionTarget[];
  readonly maxPartners?: number;
  /** The fight is won once this NPC is defeated. */
  readonly boss?: ActorId;
}

/**
 * The open lobby floor as a fight whose every blow is written down: the test names what happens on
 * each tick and in which hook, so a shared engine rule can be driven without a real boss's schedule.
 */
export class ScriptedEncounter extends LobbyEncounter {
  /** Every hook call, in order. */
  readonly calls: { readonly tick: number; readonly hook: string }[] = [];
  readonly attacksStarted: EncounterPlayerAttackStartedInfo[] = [];
  readonly attacksResolved: EncounterPlayerAttackInfo[] = [];
  readonly npcInteractions: EncounterNpcInteraction[] = [];
  readonly locInteractions: EncounterLocInteraction[] = [];
  readonly maxPartners: number | undefined;
  private outcome: EncounterOutcome = { phase: 'active' };

  constructor(private readonly script: EncounterScript) {
    super();
    this.maxPartners = script.maxPartners;
  }

  override getIntroConfig(): null {
    return null;
  }

  override createNpcs(): NpcActor[] {
    return [...(this.script.npcs ?? [])];
  }

  getEngineRules(): EncounterEngineRules | undefined {
    return this.script.rules;
  }

  acceptsInput(): boolean {
    return true;
  }

  getLocInteractionTargets(): readonly EncounterLocInteractionTarget[] {
    return this.script.locs ?? [];
  }

  private at(ctx: EncounterContext, hook: string): ScriptedTick | undefined {
    this.calls.push({ tick: ctx.tick, hook });
    return this.script.ticks?.[ctx.tick];
  }

  override resolveHazards(ctx: EncounterContext): EnvironmentalDamage[] {
    return [...(this.at(ctx, 'resolveHazards')?.hazards?.(ctx) ?? [])];
  }

  prepareNpcBand(ctx: EncounterContext): void {
    this.at(ctx, 'prepareNpcBand')?.npcBand?.(ctx);
  }

  processNpcTick(npc: NpcActor, ctx: EncounterContext): EncounterTickResult {
    const attacks = this.at(ctx, `processNpcTick:${npc.id}`)?.npcAttacks?.(npc, ctx) ?? [];
    return { npcAttacks: attacks.filter((attack) => attack.attackerId === npc.id), environmentalDamages: [] };
  }

  completeNpcBand(ctx: EncounterContext): EnvironmentalDamage[] {
    return [...(this.at(ctx, 'completeNpcBand')?.bandEnd?.(ctx) ?? [])];
  }

  override processPostTick(ctx: EncounterContext): EnvironmentalDamage[] {
    return [...(this.at(ctx, 'processPostTick')?.postTick?.(ctx) ?? [])];
  }

  onPlayerAttackStarted(info: EncounterPlayerAttackStartedInfo): void {
    this.attacksStarted.push(info);
  }

  onPlayerAttackResolved(info: EncounterPlayerAttackInfo): void {
    this.attacksResolved.push(info);
  }

  onNpcInteraction(input: EncounterNpcInteraction): void {
    this.npcInteractions.push(input);
  }

  onLocInteraction(input: EncounterLocInteraction): void {
    this.locInteractions.push(input);
  }

  onNpcDefeated({ npcId, tick }: EncounterNpcDefeat): void {
    if (npcId === this.script.boss) {
      this.outcome = {
        phase: 'victory',
        decisiveTick: tick,
        completionTick: tick,
        primaryActorId: npcId,
        completionActorIds: [npcId],
      };
    }
  }

  override getOutcome(): EncounterOutcome {
    return this.outcome;
  }
}

/** A stationary NPC with level-1 defences, so a player's hits on it land and are rolled as on any monster. */
export function scriptedNpc(
  overrides: Pick<NpcActor, 'id'> & { readonly position: Coordinate; readonly hp?: number } & Partial<
      Omit<NpcActor, 'id' | 'position' | 'vitals'>
    >,
): NpcActor {
  const { hp = 500, position, ...rest } = overrides;
  return {
    kind: 'npc',
    role: 'boss',
    alive: true,
    position: [...position],
    previousPosition: [...position],
    facing: 0,
    size: 1,
    vitals: { hp, maxHp: hp },
    npcTypeId: 1,
    archetypeId: 'scripted',
    history: new Map(),
    formulaStats: {
      levels: { attack: 1, strength: 1, defence: 1, ranged: 1, magic: 1 },
      offensive: { atk: 0, ranged: 0, magic: 0, str: 0, rangedStr: 0, magicStr: 0 },
      defensive: { stab: 0, slash: 0, crush: 0, rangedLight: 0, rangedStandard: 0, rangedHeavy: 0, magic: 0 },
    },
    combat: {
      attackSpeed: 4,
      attackRange: 1,
      attackStyle: 'melee',
      nextActionTick: 0,
      lastAttackTick: null,
      targetId: null,
      animations: { idle: null, walk: null, run: null, attack: null, death: null },
    },
    ...rest,
  };
}
