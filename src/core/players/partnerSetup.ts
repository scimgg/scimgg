import type { Coordinate, MechanicsConfig } from '../../types/simulation';
import type { PartnerBootstrap } from '../engineRunConfig';
import type { PartnerControllerInstance } from '../partners/partner';

/** One simulated partner as the engine is given it: already resolved, so core never reads an encounter's roles. */
export interface PartnerSetup extends Omit<PartnerBootstrap, 'startPosition'> {
  /** What it is called over its head and in the fight's texts: its role's name, numbered where two partners share one. */
  readonly label: string;
  /**
   * Where it stands when a run with `mechanics` opens. The engine asks again whenever an unstarted run's setup
   * changes and on every reset. It may read only the run's setup (`Encounter.runStartMechanicsKeys`): a takeover
   * keeps that, and gives everything else the viewer's own settings.
   */
  readonly startTile: (mechanics: Readonly<Partial<MechanicsConfig>>) => Readonly<Coordinate>;
  /** What plays it, on its {@link params} and {@link options}. Called once for each run played, so no fight reads another's memory. */
  readonly createController: () => PartnerControllerInstance;
}

/** Whoever holds partners: an encounter, or what it registers for them. */
interface PartnerHost {
  readonly kind: string;
  readonly maxPartners?: number;
}

/**
 * The roster in slot order. Throws on one the encounter cannot hold or whose slots do not name one
 * character each. Every roster passes here before a run has it: a new run's, a recording's and a reset's.
 */
export function resolvePartnerRoster<Partner extends { readonly slot: number }>(
  partners: readonly Partner[],
  encounter: PartnerHost,
): readonly Partner[] {
  const maxPartners = encounter.maxPartners ?? 0;
  if (partners.length > maxPartners) {
    throw new Error(`'${encounter.kind}' takes at most ${maxPartners} simulated partners, got ${partners.length}`);
  }
  const slots = new Set(partners.map(({ slot }) => slot));
  const outside = partners.some(({ slot }) => !Number.isInteger(slot) || slot < 1 || slot > maxPartners);
  if (slots.size !== partners.length || outside) {
    throw new Error(`each simulated partner needs its own slot, a whole number from 1 to ${maxPartners}`);
  }
  return [...partners].sort((a, b) => a.slot - b.slot);
}

/** What a recording of a run with `mechanics` keeps of `partner`: everything but the code that plays it. */
export function recordPartner(
  { slot, roleId, params, options, loadout, stats, startTile }: PartnerSetup,
  mechanics: Readonly<Partial<MechanicsConfig>>,
): PartnerBootstrap {
  return structuredClone({ slot, roleId, params, options, loadout, stats, startPosition: startTile(mechanics) });
}

/**
 * The partners the `recorded` roster of a run with `mechanics` asks for, out of the ones this engine was built
 * with (`own`); none for a solo config. Throws on a roster the encounter cannot hold, and on a partner that is
 * not in every respect one of its own, rather than starting the fight with someone else or without them.
 */
export function partnersOfRun(
  own: readonly PartnerSetup[],
  recorded: readonly PartnerBootstrap[],
  mechanics: Readonly<Partial<MechanicsConfig>>,
  encounter: PartnerHost,
): readonly PartnerSetup[] {
  return resolvePartnerRoster(recorded, encounter).map((partner) => {
    const setup = own.find(({ slot }) => slot === partner.slot);
    if (setup === undefined || !sameData(recordPartner(setup, mechanics), partner)) {
      throw new Error(`this engine was not built with the '${partner.roleId}' partner in slot ${partner.slot}`);
    }
    return setup;
  });
}

/** Whether two pieces of plain data are the same, in any key order; a field left out equals one that is undefined. */
function sameData(a: unknown, b: unknown): boolean {
  if (typeof a !== 'object' || typeof b !== 'object' || a === null || b === null) return Object.is(a, b);
  return [...new Set([...Object.keys(a), ...Object.keys(b)])].every((key) =>
    sameData(Reflect.get(a, key), Reflect.get(b, key)),
  );
}
