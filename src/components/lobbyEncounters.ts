import type { BossCard } from './EncounterPicker';

export function encounterContext({ title, presentation: { setupContext, tagline } }: BossCard): string | undefined {
  return setupContext === title ? tagline : (setupContext ?? tagline);
}

export function encounterSummary(boss: BossCard): string {
  return boss.presentation.librarySummary ?? encounterContext(boss) ?? boss.subtitle;
}

/** Whether `kind`, a base kind or one of its contracts, is started from this card. */
export const ownsKind = (boss: BossCard, kind: string) =>
  boss.kind === kind || boss.variants.some((variant) => variant.encounterKind === kind);
