import { expect } from 'vitest';
import type { ActorId } from '../../../../core/actors/types';
import { isCoreEvent } from '../../../../core/events/types';
import { observeTick, type PartnerTick } from '../../../../core/partners/observation';
import type { PartnerControllerInstance } from '../../../../core/partners/partner';
import type { Tile } from '../../../../core/partners/view';
import type { PlayerInput } from '../../../../core/playerInput';
import { PLAYER_ACTOR_ID } from '../../../../core/players/playerIds';
import type { SimulationEngine } from '../../../../core/SimulationEngine';
import type { MechanicsConfig } from '../../../../types/simulation';
import { createOlmTestObjTypeLoader } from '../../../greatOlm/__tests__/olmTestHelpers';
import { createPartnerEngine } from '../../../partnerFight';
import { requestedPartners } from '../../../partnerRoster';
import { VERZIK_PHASE_THREE_ID } from '../../constants';
import { VERZIK_START_KEY, VERZIK_TARGETS_USER_KEY, type VerzikEncounter } from '../../VerzikEncounter';
import { verzikCertification } from '../certification';
import { verzikMelee } from '../melee';
import { createVerzikObserver, type VerzikPartnerView, verzikFacts } from '../view';

/** Fights a tick at a time for the tests of Verzik's role, with all that each partner was shown and did. */

/** As many of her role as `count`, in slots from 1. */
export const teamOf = (count: number) =>
  requestedPartners(
    'verzik',
    Array.from({ length: count }, (_, index) => ({ slot: index + 1, roleId: verzikMelee.id })),
  );

export interface Mind {
  readonly views: VerzikPartnerView[];
  readonly inputs: (readonly PlayerInput[])[];
  readonly character: PartnerControllerInstance;
}

type Shown = (tick: PartnerTick) => PartnerTick;

/** A view as data. In what order the tornadoes come says nothing of them, and is made up too. */
function asData(view: VerzikPartnerView): unknown {
  const { tornadoes, ...rest } = JSON.parse(JSON.stringify(view)) as VerzikPartnerView;
  return { ...rest, tornadoes: tornadoes.map((tornado) => JSON.stringify(tornado)).sort() };
}

export function mind(
  /** Changes each tick before the observer sees it. */
  shown: Shown = (tick) => tick,
  /**
   * Makes up what nobody could see, for a double of this partner that watches the same fight: it must be shown and
   * decide the same, and on views that went through JSON, which leaves only data: no engine, function or class.
   */
  mislead?: Shown,
  /** Watches, and does nothing. */
  asleep: () => boolean = () => false,
): Mind {
  const views: VerzikPartnerView[] = [];
  const inputs: (readonly PlayerInput[])[] = [];
  const [observe, role] = [createVerzikObserver(), verzikMelee.create()];
  const double = {
    observe: createVerzikObserver(),
    role: verzikMelee.create(),
    view: null as VerzikPartnerView | null,
  };
  const character: PartnerControllerInstance = {
    observe: (source) => {
      const tick = shown(source);
      views.push(observe(observeTick(tick, views.at(-1) ?? null, verzikFacts(tick))));
      if (mislead === undefined) return;
      const madeUp = mislead(source);
      double.view = double.observe(observeTick(madeUp, double.view, verzikFacts(madeUp)));
    },
    decide: () => {
      const view = views[views.length - 1];
      const decided = asleep() ? [] : role.decide(view);
      inputs.push(decided);
      if (double.view !== null) {
        const plain = JSON.parse(JSON.stringify(double.view)) as VerzikPartnerView;
        expect(asData(plain), `on ${view.tick}`).toEqual(asData(view));
        expect(double.role.decide(plain), `on ${view.tick}`).toEqual(decided);
      }
      return decided;
    },
  };
  return { views, inputs, character };
}

export interface FightOptions {
  readonly start?: string;
  readonly seed?: number;
  readonly mechanics?: Readonly<Partial<MechanicsConfig>>;
  /** What one partner is shown, by slot. */
  readonly shown?: Readonly<Record<number, Shown>>;
  /** What one partner's double is shown instead ({@link mind}), by slot. */
  readonly misled?: Readonly<Record<number, Shown>>;
  /** Hitpoints one starts with, with nothing to eat, by slot. */
  readonly hungry?: Readonly<Record<number, number>>;
  /** What the user does before each tick: a tile to go to. */
  readonly user?: (tick: number, engine: SimulationEngine) => Tile | null;
}

export interface Blow {
  readonly tick: number;
  readonly targetId: ActorId;
  readonly source: string;
  readonly damage: number;
  readonly attackType: string;
  /** The right protection prayer met it. */
  readonly answered: boolean;
}

/** What finds anyone wherever they stand, or is taken on purpose. */
const TAKEN: ReadonlySet<string> = new Set([
  'Verzik lightning',
  'Verzik blood spell',
  'Verzik green ball',
  'SelfDamage',
]);

/** A team beside a user who cannot die and stands still unless told. */
export class Fight {
  readonly engine: SimulationEngine;
  readonly minds: readonly Mind[];
  /** Whom she was really on after each tick, by tick. */
  readonly tanks = new Map<number, ActorId | null>();
  /** Every attack a partner has made. */
  readonly swings: { readonly tick: number; readonly by: ActorId }[] = [];
  /**
   * The partners watch and do nothing, and nothing hurts them: for the way to what a test is about, which is nearly all
   * of what a fight costs to play.
   */
  asleep = false;
  private readonly user: NonNullable<FightOptions['user']>;

  constructor(partners: number, options: FightOptions = {}) {
    this.minds = Array.from({ length: partners }, (_, index) =>
      mind(options.shown?.[index + 1], options.misled?.[index + 1], () => this.asleep),
    );
    this.user = options.user ?? (() => null);
    this.engine = createPartnerEngine({
      certification: verzikCertification,
      roleId: verzikMelee.id,
      seed: options.seed ?? 1,
      itemStats: createOlmTestObjTypeLoader(),
      mechanics: {
        infiniteHealth: true,
        // She picks among everyone, unless a test is about the option.
        [VERZIK_TARGETS_USER_KEY]: false,
        [VERZIK_START_KEY]: options.start ?? 'phase-three',
        ...options.mechanics,
      },
      partners: teamOf(partners).map((setup, index) => {
        const hp = options.hungry?.[index + 1];
        const mine = { ...setup, createController: () => this.minds[index].character };
        if (hp === undefined) return mine;
        const inventory = setup.loadout.inventory.map((item) => (item?.id === 13441 ? null : item));
        return {
          ...mine,
          loadout: { ...setup.loadout, inventory },
          stats: { ...setup.stats, hitpoints: { current: hp, max: 99 } },
        };
      }),
    });
  }

  get encounter(): VerzikEncounter {
    return this.engine['encounter'] as VerzikEncounter;
  }
  get tick(): number {
    return this.engine.currentTick;
  }
  get won(): boolean {
    return this.engine.getState().encounterOutcome.phase !== 'active';
  }
  tileOf(id: ActorId): Tile {
    const actor = this.engine['worldState'].getPlayerById(id);
    if (actor === null) throw new Error(`Expected '${id}'`);
    return [actor.position[0], actor.position[1]];
  }
  her() {
    return this.engine['worldState'].getNpc(VERZIK_PHASE_THREE_ID);
  }

  /** Plays on until `until` holds after a tick; false if `ticks` go by first, or the fight ends. */
  playUntil(until: () => boolean, ticks = 1500): boolean {
    for (let played = 0; played < ticks && !this.won; played++) {
      const [x, y] = this.user(this.tick + 1, this.engine) ?? this.tileOf(PLAYER_ACTOR_ID);
      this.engine.advanceTick([x, y]);
      if (this.asleep) for (const { vitals } of this.engine['worldState'].getPlayers()) vitals.hp = vitals.maxHp;
      this.tanks.set(this.tick, this.her()?.combat.targetId ?? null);
      for (const { sourceId: by } of this.attacks())
        if (by !== PLAYER_ACTOR_ID) this.swings.push({ tick: this.tick, by });
      if (until()) return true;
    }
    return false;
  }
  play(ticks: number): this {
    this.playUntil(() => false, ticks);
    return this;
  }
  /** To the end, or `ticks` more. */
  finish(ticks = 1500): this {
    this.playUntil(() => this.won, ticks);
    return this;
  }

  /** Every hit a partner has taken that it could have done something about. */
  avoidable(): readonly Blow[] {
    return this.blows().filter(
      ({ tick, targetId, source, answered, attackType }) =>
        targetId !== PLAYER_ACTOR_ID &&
        // Her Phase 3 melee is her tank's to avoid, for everyone. It lands two ticks after she makes it.
        !(source === 'Verzik' && attackType === 'melee' && targetId !== this.tanks.get(tick - 2)) &&
        !TAKEN.has(source) &&
        !answered &&
        // The green ball, taken alone.
        !(source === 'Verzik' && attackType === 'typeless'),
    );
  }
  blows(): readonly Blow[] {
    return this.engine
      .getDamageHistory()
      .flatMap(({ tick, targetId, source, effectiveDamage: damage, prayedCorrectly, attackType }) =>
        targetId === PLAYER_ACTOR_ID || targetId.startsWith('partner:')
          ? [{ tick, targetId, source: String(source), damage, attackType, answered: prayedCorrectly === true }]
          : [],
      );
  }
  /** Everyone her melees have hit. */
  melees(): readonly Blow[] {
    return this.blows().filter(({ source, attackType }) => source === 'Verzik' && attackType === 'melee');
  }
  /** The attacks that left on the last tick. */
  attacks(): readonly { readonly sourceId: ActorId; readonly targetId: ActorId }[] {
    return this.engine
      .getLastTickEvents()
      .flatMap((event) =>
        isCoreEvent(event, 'attack_started') ? [{ sourceId: event.sourceId, targetId: event.targetId }] : [],
      );
  }
}
