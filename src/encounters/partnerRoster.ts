import type { PartnerBootstrap } from '../core/engineRunConfig';
import { resolveOptions, resolveParams } from '../core/partners/params';
import {
  type OptionChoices,
  type ParamOverrides,
  type PartnerRole,
  type PartnerSupport,
  partnerRole,
} from '../core/partners/partner';
import { type PartnerSetup, resolvePartnerRoster } from '../core/players/partnerSetup';
import { combatSuppliesEqual, normalizeCombatSupplies } from '../types/encounterLoadout';
import { createDefaultStats } from '../types/playerState';
import type { MechanicsConfig } from '../types/simulation';
import { partnersForKind } from './modules';

/** A simulated partner someone chose: which role plays in which slot. */
export interface PartnerRequest {
  /** 1 to the encounter's `maxPartners`, and its own. */
  readonly slot: number;
  readonly roleId: string;
  /** Changes to the role's default parameters. */
  readonly params?: ParamOverrides;
  /** What the user chose about how it plays, where that differs from the role's defaults. */
  readonly options?: OptionChoices;
}

/** The partners a new run asks for, on their roles' own loadouts. Throws on any the encounter does not offer. */
export function requestedPartners(kind: string, requests: readonly PartnerRequest[]): readonly PartnerSetup[] {
  return roster(kind, requests, ({ slot, roleId, params, options }, role, { label, startTile }) =>
    setupOf(role, {
      slot,
      roleId,
      label,
      params: resolveParams(role.params, params),
      options: resolveOptions(role.options ?? {}, options),
      loadout: role.loadout,
      stats: createDefaultStats(),
      startTile,
    }),
  );
}

/**
 * The partners a recording of a run with `mechanics` was made with. Throws on any this build would not have
 * started the same run with, since the fight they decided cannot be rebuilt.
 */
export function recordedPartners(
  kind: string,
  recorded: readonly PartnerBootstrap[],
  mechanics: Readonly<Partial<MechanicsConfig>>,
): readonly PartnerSetup[] {
  return roster(kind, recorded, ({ startPosition, ...partner }, role, { label, startTile }) => {
    const { slot, params, options, loadout } = partner;
    // Resolving refuses an unknown name or a bad value, so only a missing one is left: its default may be new.
    if (
      Object.keys(resolveParams(role.params, params)).length !== Object.keys(params).length ||
      Object.keys(resolveOptions(role.options ?? {}, options)).length !== Object.keys(options).length
    ) {
      throw new Error(`the recorded '${role.id}' partner lacks parameters or options the role has now`);
    }
    const start = startTile(mechanics);
    if (startPosition[0] !== start[0] || startPosition[1] !== start[1]) {
      throw new Error(`the partner in slot ${slot} starts on ${start}, not ${startPosition}`);
    }
    if (!combatSuppliesEqual(normalizeCombatSupplies(loadout.supplies), loadout.supplies)) {
      throw new Error(`the recorded '${role.id}' partner's supplies are malformed`);
    }
    return setupOf(role, { ...partner, label, startTile });
  });
}

function setupOf(role: PartnerRole, partner: Omit<PartnerSetup, 'createController'>): PartnerSetup {
  const createController = () => role.create(partner.params, partner.options);
  // Only the role knows which of its parameters go together, and a run makes its controller on its first
  // tick. So one is made and thrown away here, where a bad combination can still be refused.
  createController();
  requireSwitches(role, partner);
  return { ...partner, createController };
}

/** Throws when a piece of gear the role changes into is neither carried nor worn, before the fight comes to need it. */
function requireSwitches(role: PartnerRole, { loadout, options }: Pick<PartnerSetup, 'loadout' | 'options'>): void {
  for (const { worn } of role.switchesTo?.(options) ?? []) {
    for (const [slot, itemId] of Object.entries(worn)) {
      // A slot the set leaves as it is.
      if (itemId === undefined || loadout.equipment[slot as keyof typeof worn] === itemId) continue;
      if (!loadout.inventory.some((item) => item?.id === itemId)) {
        throw new Error(`the '${role.id}' partner has no item ${itemId} to switch to (${slot})`);
      }
    }
  }
}

/**
 * What `entry` is called wherever its fight names it: its role, with its slot's number after it when another of the
 * `roster` plays the same one. The number is the one the setup shows, and stays when another partner leaves.
 */
export function partnerLabel(
  support: PartnerSupport,
  roster: readonly Pick<PartnerRequest, 'roleId'>[],
  { slot, roleId }: Pick<PartnerRequest, 'slot' | 'roleId'>,
): string {
  const { label } = partnerRole(support, roleId);
  return roster.filter((other) => other.roleId === roleId).length > 1 ? `${label} ${slot}` : label;
}

function roster<Entry extends { readonly slot: number; readonly roleId: string }>(
  kind: string,
  entries: readonly Entry[],
  resolve: (entry: Entry, role: PartnerRole, seat: Pick<PartnerSetup, 'label' | 'startTile'>) => PartnerSetup,
): readonly PartnerSetup[] {
  if (entries.length === 0) return [];
  const partners = partnersForKind(kind);
  if (partners === undefined) throw new Error(`'${kind}' has no simulated partners`);
  const { support, startTile } = partners;
  return resolvePartnerRoster(entries, support).map((entry) =>
    resolve(entry, partnerRole(support, entry.roleId), {
      label: partnerLabel(support, entries, entry),
      startTile: (mechanics) => startTile(entry.slot, mechanics),
    }),
  );
}
