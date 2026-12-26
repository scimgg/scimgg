import type { DamageHistoryEntry, MechanicsConfig, SimulationState } from '../../types/simulation';
import type { ActorId } from '../actors/types';
import { isCoreEvent } from '../events/types';
import type { PlayerInput } from '../playerInput';
import { PLAYER_ACTOR_ID } from '../players/playerIds';
import { hadEffect, isLegalInput } from './inputs';
import { observeTick, type PartnerTick } from './observation';
import { resolveOptions } from './params';
import { type OptionChoices, type PartnerControllerInstance, type PartnerSupport, partnerRole } from './partner';
import type { PartnerView } from './view';

/** What can be judged of any partner in any fight. */
export type ObservedKind =
  | 'hazard hit'
  | 'wrong prayer'
  | 'missing prayer'
  | 'ready attack unused'
  | 'illegal input'
  | 'input without effect'
  | 'death';

/** One thing that happened to or was done by the partner, and when: enough to find it in the fight. */
export interface PartnerIncident {
  readonly tick: number;
  /** An {@link ObservedKind}, or one of the encounter's own mistakes. */
  readonly kind: string;
  readonly detail: string;
  /** The damage record's source, when it is a hit taken. */
  readonly source?: string;
}

/** What an encounter adds to its partners so their roles can be played and judged on numbered fights. */
export interface PartnerCertification {
  readonly support: PartnerSupport;
  /**
   * The encounter seeds and start tile of fight number `seed`: the same number, the same fight. `mechanics` is the
   * run's, for an encounter whose setup moves the start.
   */
  readonly fight: (
    seed: number,
    mechanics: Readonly<Partial<MechanicsConfig>>,
  ) => {
    readonly seeds: Readonly<Record<string, unknown>>;
    readonly start: readonly [number, number];
  };
  /**
   * The observations that count as failures, by role id. A death, an illegal input and the encounter's
   * own mistakes always do; the rest depends on the job, since a role that runs is not judged on attacks.
   */
  readonly failures: Readonly<Record<string, readonly ObservedKind[]>>;
  /** Whether an incident is no failure after all: a choice the role was played with asked for it, or its cause is judged already. */
  readonly excused?: (incident: PartnerIncident, options: Readonly<Record<string, boolean>>) => boolean;
  /** What the partner `actorId` did wrong on a tick by this encounter's rules, and nobody else's doing. */
  readonly mistakes?: (tick: PartnerTick, actorId: ActorId) => readonly Omit<PartnerIncident, 'tick'>[];
}

/** A role and the choices it is played with, where they differ from its defaults. */
export interface PlayedRole {
  readonly roleId: string;
  readonly options?: OptionChoices;
}

/**
 * How a fight went for one character, as plain data. Every number is read from what the engine
 * resolved, never from the controller's own opinion, so one that misjudges a danger is caught by it.
 */
export interface PartnerScore {
  /**
   * `victory`: the encounter completed. `decided`: its last kill was made and the ticks ran out before it
   * completed. `unfinished`: they ran out before that.
   */
  readonly outcome: 'victory' | 'decided' | 'died' | 'unfinished';
  /** The tick the deciding kill was made on, or null; a character can still die after it. */
  readonly decidedOn: number | null;
  /** Ticks played. */
  readonly ticks: number;
  /** Hits taken and what they dealt, by the damage record's source; a hit of 0 counts. */
  readonly damageTaken: Readonly<Record<string, { readonly hits: number; readonly damage: number }>>;
  /** Hits a protection prayer answers, by the prayer up when each was judged. */
  readonly prayers: { readonly right: number; readonly wrong: number; readonly missing: number };
  readonly attacks: {
    readonly made: number;
    /** Ticks an attack sat ready and unused while something could be attacked. */
    readonly readyTicksUnused: number;
  };
  readonly damageDealt: number;
  /** Doses and food used, by the id each item had. */
  readonly suppliesUsed: Readonly<Record<number, number>>;
  readonly inputs: { readonly made: number; readonly illegal: number; readonly withoutEffect: number };
  /** Everything observed that could be held against a role, in order. */
  readonly incidents: readonly PartnerIncident[];
  /** The incidents that count against this one. */
  readonly failures: readonly PartnerIncident[];
}

/**
 * Plays as `character` does and scores it on the way: a {@link PartnerControllerInstance} around another,
 * so the same judgment serves a partner in the user's place (`runPartner`) and one the engine plays beside
 * the user. Inputs a partner could not make are noted and held back. One judge scores one run.
 */
export class PartnerJudge implements PartnerControllerInstance {
  private readonly failing: ReadonlySet<string>;
  private view: PartnerView | null = null;
  private made: readonly PlayerInput[] = [];
  private hitsReadTo = 0;
  private readonly damageTaken: Record<string, { hits: number; damage: number }> = {};
  private readonly prayers = { right: 0, wrong: 0, missing: 0 };
  private readonly attacks = { made: 0, readyTicksUnused: 0 };
  private readonly suppliesUsed: Record<number, number> = {};
  private readonly inputs = { made: 0, illegal: 0, withoutEffect: 0 };
  private readonly incidents: PartnerIncident[] = [];
  private readonly mistakes = new Set<PartnerIncident>();
  private readonly options: Readonly<Record<string, boolean>>;
  private damageDealt = 0;

  constructor(
    private readonly character: PartnerControllerInstance,
    private readonly certification: PartnerCertification,
    { roleId, options }: PlayedRole,
  ) {
    this.options = resolveOptions(partnerRole(certification.support, roleId).options ?? {}, options);
    const failures = certification.failures[roleId];
    if (failures === undefined) throw new Error(`nothing says what the '${roleId}' role is judged on`);
    this.failing = new Set<ObservedKind>(['death', 'illegal input', ...failures]);
  }

  observe(source: PartnerTick): void {
    this.witness(source);
    this.character.observe(source);
  }

  /** The tick the character died on, which is judged like any other, though the dead are shown nothing and decide nothing. */
  observeDeath(source: PartnerTick): void {
    this.witness(source);
  }

  private witness(source: PartnerTick): void {
    const before = this.view;
    const after = observeTick(source, before, null);
    if (before === null) this.hitsReadTo = after.tick;
    else this.judge(source, before, after);
    this.view = after;
  }

  decide(): readonly PlayerInput[] {
    const { view } = this;
    const decided = this.character.decide();
    if (view === null) throw new Error('a partner decides only after it has observed a tick');
    this.made = decided.filter((input) => {
      const legal = isLegalInput(input, view);
      if (!legal) {
        this.inputs.illegal += 1;
        this.observed(view.tick, 'illegal input', JSON.stringify(input));
      }
      return legal;
    });
    this.inputs.made += decided.length;
    return this.made;
  }

  /** The score as the run stands in `state`. */
  score(state: SimulationState): PartnerScore {
    if (this.view === null) throw new Error('nothing has been played to score');
    const actorId = this.view.self.id;
    this.readHits(state, actorId);
    const incidents = [...this.incidents];
    const diedOn = deathOf(state, actorId);
    if (diedOn !== null) {
      const last = state.damageHistory.filter(({ targetId, tick }) => targetId === actorId && tick <= diedOn).at(-1);
      incidents.push({ tick: diedOn, kind: 'death', detail: `after ${last?.source ?? 'no hit'}` });
    }
    const { encounterOutcome: fight } = state;
    return {
      outcome:
        diedOn !== null
          ? 'died'
          : fight.phase === 'active'
            ? 'unfinished'
            : fight.phase === 'resolving'
              ? 'decided'
              : 'victory',
      decidedOn: fight.phase === 'active' ? null : fight.decisiveTick,
      ticks: diedOn ?? state.currentTick,
      damageTaken: this.damageTaken,
      prayers: this.prayers,
      attacks: this.attacks,
      damageDealt: this.damageDealt,
      suppliesUsed: this.suppliesUsed,
      inputs: this.inputs,
      incidents,
      failures: incidents.filter(
        (incident) =>
          (this.mistakes.has(incident) || this.failing.has(incident.kind)) &&
          this.certification.excused?.(incident, this.options) !== true,
      ),
    };
  }

  private judge(source: PartnerTick, before: PartnerView, after: PartnerView): void {
    const { tick, self } = after;
    for (const [index, input] of this.made.entries()) {
      if (!hadEffect(this.made, index, before.self, after)) {
        // Death takes back what it clicked, which was no mistake.
        if (!self.alive) continue;
        this.inputs.withoutEffect += 1;
        this.observed(before.tick, 'input without effect', JSON.stringify(input));
      } else if (input.kind === 'action' && input.action.type === 'itemAction') {
        const id = before.self.inventory[input.action.inventoryIndex]?.id;
        if (id !== undefined) this.suppliesUsed[id] = (this.suppliesUsed[id] ?? 0) + 1;
      }
    }
    this.readHits(source.state, self.id);
    for (const event of source.events) {
      if (isCoreEvent(event, 'attack_started') && event.sourceId === self.id) this.attacks.made += 1;
    }
    // An attack that left on this tick has already moved the next one on, so one still due was not used.
    if (self.alive && self.nextAttackTick <= tick && after.npcs.some((npc) => npc.clickable)) {
      this.attacks.readyTicksUnused += 1;
      this.observed(tick, 'ready attack unused', `ready since ${Math.max(0, self.nextAttackTick)}`);
    }
    for (const mistake of this.certification.mistakes?.(source, self.id) ?? []) {
      const incident = { tick, ...mistake };
      this.incidents.push(incident);
      this.mistakes.add(incident);
    }
  }

  private observed(tick: number, kind: ObservedKind, detail: string, source?: string): void {
    this.incidents.push({ tick, kind, detail, ...(source === undefined ? {} : { source }) });
  }

  /** The damage record is in tick order, so what is new is its tail. */
  private readHits({ damageHistory, currentTick }: SimulationState, actorId: ActorId): void {
    let from = damageHistory.length;
    while (from > 0 && damageHistory[from - 1].tick > this.hitsReadTo) from -= 1;
    this.hitsReadTo = currentTick;
    for (const entry of damageHistory.slice(from)) {
      if (entry.targetId === actorId) this.hit(entry);
      // The user's hits, their thrall's among them, name no one; a partner's name it.
      else if ((entry.source === 'PlayerAttack' ? PLAYER_ACTOR_ID : entry.sourceId) === actorId) {
        this.damageDealt += entry.effectiveDamage;
      }
    }
  }

  private hit(entry: DamageHistoryEntry): void {
    const source = String(entry.source);
    this.damageTaken[source] ??= { hits: 0, damage: 0 };
    const taken = this.damageTaken[source];
    taken.hits += 1;
    taken.damage += entry.effectiveDamage;
    if (entry.prayedCorrectly === true) {
      this.prayers.right += 1;
      return;
    }
    const answer = entry.activePrayer === null ? 'missing' : 'wrong';
    if (entry.prayedCorrectly === false) this.prayers[answer] += 1;
    this.observed(
      entry.tick,
      entry.prayedCorrectly === null ? 'hazard hit' : `${answer} prayer`,
      `${source} (${entry.attackType}) for ${entry.effectiveDamage}, praying ${entry.activePrayer ?? 'nothing'}`,
      source,
    );
  }
}

function deathOf(state: SimulationState, actorId: ActorId): number | null {
  if (actorId === PLAYER_ACTOR_ID) return state.isAlive ? null : state.currentTick;
  return state.partners?.find(({ id }) => id === actorId)?.diedTick ?? null;
}
