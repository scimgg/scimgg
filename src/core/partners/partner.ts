import type { EncounterLoadout } from '../../types/encounterLoadout';
import type { PlayerInput } from '../playerInput';
import type { GearSet, PartnerController } from './controller';
import { observeTick, type PartnerObservation, type PartnerTick } from './observation';
import {
  type OptionSpecs,
  type OptionsOf,
  type ParamSpecs,
  type ParamsOf,
  resolveOptions,
  resolveParams,
} from './params';
import type { PartnerView } from './view';

/**
 * One character being played. The engine tells it every committed tick in order, the opening one
 * included, then asks for the inputs to apply before the next. It never touches the engine itself.
 */
export interface PartnerControllerInstance {
  observe(tick: PartnerTick): void;
  /** The inputs for the tick after the last one observed, in click order. */
  decide(): readonly PlayerInput[];
}

/** One way to play an encounter, as whoever offers or runs it sees it. */
export interface PartnerRole {
  readonly id: string;
  /** What a player choosing a partner reads. */
  readonly label: string;
  /** How this role fights, shown beside its options in the configurer. */
  readonly about?: string;
  readonly loadout: EncounterLoadout;
  /** What the user may choose about how it plays, by id; absent when there is nothing to choose. */
  readonly options?: OptionSpecs;
  readonly params: ParamSpecs;
  /** The sets it changes into during a fight on `options`: it cannot play without carrying or wearing every piece of each. */
  readonly switchesTo?: (options?: OptionChoices) => readonly GearSet[];
  /** A fresh character on the role's defaults with `params` and `options` on top. Each fight gets its own. */
  readonly create: (params?: ParamOverrides, options?: OptionChoices) => PartnerControllerInstance;
}

export type ParamOverrides = Readonly<Partial<Record<string, number>>>;
export type OptionChoices = Readonly<Partial<Record<string, boolean>>>;

/** The simulated partners an encounter can be played with. */
export interface PartnerSupport {
  readonly kind: string;
  /** The most partners that can join one fight, beside the user's character. */
  readonly maxPartners: number;
  readonly roles: readonly PartnerRole[];
}

/** The role `id` of `support`. Throws when it has none. */
export function partnerRole(support: PartnerSupport, id: string): PartnerRole {
  const role = support.roles.find((candidate) => candidate.id === id);
  if (role === undefined) throw new Error(`'${support.kind}' has no '${id}' partner`);
  return role;
}

/** A role as its encounter writes it: the strategy reads the encounter's own view. */
export interface PartnerStrategy<View extends PartnerView> extends Omit<PartnerRole, 'create'> {
  readonly create: (params?: ParamOverrides, options?: OptionChoices) => PartnerController<View>;
}

/** Defines a role whose `create` reads its own parameters and options by name. Throws on defaults the role refuses. */
export function partnerStrategy<
  View extends PartnerView,
  const Params extends ParamSpecs,
  const Options extends OptionSpecs,
>(role: {
  readonly id: string;
  readonly label: string;
  readonly about?: string;
  readonly loadout: EncounterLoadout;
  readonly options?: Options;
  readonly params: Params;
  readonly switchesTo?: (options: OptionsOf<Options>) => readonly GearSet[];
  readonly create: (params: ParamsOf<Params>, options: OptionsOf<Options>) => PartnerController<View>;
}): PartnerStrategy<View> {
  const chosen = (options?: OptionChoices) => resolveOptions<Options>(role.options ?? ({} as Options), options);
  const create = (params?: ParamOverrides, options?: OptionChoices) =>
    role.create(resolveParams(role.params, params), chosen(options));
  create();
  return { ...role, switchesTo: (options) => role.switchesTo?.(chosen(options)) ?? [], create };
}

/**
 * Defines the partners of an encounter.
 *
 * `facts` is the one place that reads the encounter's snapshot and events for a partner, so it decides
 * what a partner can know: only what a player could see on that tick, or knows of every such fight, as
 * freshly built data. The observer remembers what earlier ticks showed and makes the view the strategies
 * read. Neither it nor a strategy is ever given the engine's own state.
 */
export function definePartnerSupport<Facts, View extends PartnerView>(support: {
  readonly kind: string;
  readonly maxPartners: number;
  readonly facts: (tick: PartnerTick) => Facts;
  readonly createObserver: () => (seen: PartnerObservation<Facts>) => View;
  readonly roles: readonly PartnerStrategy<View>[];
}): PartnerSupport {
  const { kind, maxPartners, facts, createObserver } = support;
  return {
    kind,
    maxPartners,
    roles: support.roles.map((role) => ({
      ...role,
      create: (params, options) => {
        const controller = role.create(params, options);
        const observe = createObserver();
        let view: View | null = null;
        return {
          observe: (tick) => {
            view = observe(observeTick(tick, view, facts(tick)));
          },
          decide: () => {
            if (view === null) throw new Error('a partner decides only after it has observed a tick');
            return controller.decide(view);
          },
        };
      },
    })),
  };
}
