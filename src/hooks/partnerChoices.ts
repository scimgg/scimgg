import { z } from 'zod';
import type { EngineRunBootstrap } from '../core/engineRunConfig';
import { partnersForKind } from '../encounters/modules';
import { type PartnerRequest, requestedPartners } from '../encounters/partnerRoster';

/** A simulated partner as the setup saves it: a slot, who plays in it, and options changed from the role's defaults. */
export type PartnerChoice = Pick<PartnerRequest, 'slot' | 'roleId' | 'options'>;

/**
 * The saved `choices` that `kind` can start with today. One for a slot, role or option it does not
 * offer is dropped, which leaves the slot off or the option at its default; an option equal to its
 * default is dropped too, so equal rosters read the same. None for a kind without partners.
 */
export function offeredPartners(kind: string, choices: readonly PartnerChoice[] = []): readonly PartnerChoice[] {
  const support = partnersForKind(kind)?.support;
  if (!support) return [];
  const bySlot = new Map<number, PartnerChoice>();
  for (const { slot, roleId, options = {} } of choices) {
    const role = support.roles.find(({ id }) => id === roleId);
    if (!role || slot > support.maxPartners || bySlot.has(slot)) continue;
    const changed = Object.entries(role.options ?? {}).flatMap(([id, spec]) => {
      const choice = Object.hasOwn(options, id) ? options[id] : undefined;
      return choice === undefined || choice === spec.default ? [] : [[id, choice] as const];
    });
    bySlot.set(slot, { slot, roleId, ...(changed.length > 0 ? { options: Object.fromEntries(changed) } : {}) });
  }
  return [...bySlot.values()].sort((a, b) => a.slot - b.slot);
}

/** Whether the run `bootstrap` describes has exactly `choices` (as {@link offeredPartners} gives them) in it. */
export function runsWithPartners(
  bootstrap: EngineRunBootstrap | undefined,
  kind: string,
  choices: readonly PartnerChoice[],
): boolean {
  const running = bootstrap?.partners ?? [];
  const wanted = requestedPartners(kind, choices);
  return (
    running.length === wanted.length &&
    wanted.every(({ slot, roleId, options }, index) => {
      const partner = running[index];
      return (
        partner.slot === slot &&
        partner.roleId === roleId &&
        Object.entries(options).every(([id, choice]) => partner.options[id] === choice)
      );
    })
  );
}

const SavedChoiceSchema = z.object({
  slot: z.number().int().positive(),
  roleId: z.string().min(1),
  options: z.unknown().optional(),
});
const RecordSchema = z.record(z.string(), z.unknown());

/**
 * Each kind's saved partners from stored data, keeping whatever has the right shape. Whether the
 * encounter still offers one is the reader's {@link offeredPartners}, so a role missing from this build
 * is not erased from the save.
 */
export function parsePartnersPerEncounter(value: unknown): Record<string, readonly PartnerChoice[]> {
  const kinds = RecordSchema.safeParse(value);
  if (!kinds.success) return {};
  const result: Record<string, readonly PartnerChoice[]> = {};
  for (const [kind, stored] of Object.entries(kinds.data)) {
    if (!Array.isArray(stored)) continue;
    const choices = stored.flatMap((entry): PartnerChoice[] => {
      const parsed = SavedChoiceSchema.safeParse(entry);
      if (!parsed.success) return [];
      const { slot, roleId, options } = parsed.data;
      const record = RecordSchema.safeParse(options);
      const switches = Object.entries(record.success ? record.data : {}).filter(
        (option): option is [string, boolean] => typeof option[1] === 'boolean',
      );
      return [{ slot, roleId, ...(switches.length > 0 ? { options: Object.fromEntries(switches) } : {}) }];
    });
    if (choices.length > 0) result[kind] = choices;
  }
  return result;
}
