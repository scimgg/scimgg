/**
 * Arceuus Timers plugin, after the Plugin Hub's (Mantic, BSD-2): which Arceuus spell timers get an
 * infobox. Presentation only: the boxes read timers the simulation already keeps.
 */
export interface ArceuusTimersOptions {
  readonly deathCharge: boolean;
  readonly deathChargeCooldown: boolean;
  readonly thrall: boolean;
  readonly thrallCooldown: boolean;
  readonly markOfDarkness: boolean;
  readonly markOfDarknessCooldown: boolean;
}

/** The Hub plugin's defaults for these options, all on. */
export const DEFAULT_ARCEUUS_TIMERS_OPTIONS: ArceuusTimersOptions = {
  deathCharge: true,
  deathChargeCooldown: true,
  thrall: true,
  thrallCooldown: true,
  markOfDarkness: true,
  markOfDarknessCooldown: true,
};

/**
 * Panel order, a spell a group, with the Hub plugin's names less the spell the group names.
 * `searchLabel` tells rows with the same label apart in settings search.
 */
export const ARCEUUS_TIMERS_OPTION_GROUPS: ReadonlyArray<{
  readonly title: string;
  readonly options: ReadonlyArray<{
    readonly key: keyof ArceuusTimersOptions;
    readonly label: string;
    readonly searchLabel: string;
  }>;
}> = [
  {
    title: 'Death Charge',
    options: [
      { key: 'deathCharge', label: 'Show Active Charge', searchLabel: 'Show Active Charge' },
      { key: 'deathChargeCooldown', label: 'Show Cooldown', searchLabel: 'Show Death Charge Cooldown' },
    ],
  },
  {
    title: 'Resurrected Thralls',
    options: [
      { key: 'thrall', label: 'Show Thrall Timer', searchLabel: 'Show Thrall Timer' },
      { key: 'thrallCooldown', label: 'Show Cooldown', searchLabel: 'Show Thrall Cooldown' },
    ],
  },
  {
    title: 'Mark of Darkness',
    options: [
      { key: 'markOfDarkness', label: 'Show Timer', searchLabel: 'Show Mark of Darkness Timer' },
      { key: 'markOfDarknessCooldown', label: 'Show Cooldown', searchLabel: 'Show Mark of Darkness Cooldown' },
    ],
  },
];

/** A stored value, key by key: anything that is not a boolean falls back to its default. */
export function parseArceuusTimersOptions(value: unknown): ArceuusTimersOptions {
  const source = typeof value === 'object' && value !== null ? (value as Record<string, unknown>) : {};
  const read = (key: keyof ArceuusTimersOptions): boolean => {
    const stored = source[key];
    return typeof stored === 'boolean' ? stored : DEFAULT_ARCEUUS_TIMERS_OPTIONS[key];
  };
  return {
    deathCharge: read('deathCharge'),
    deathChargeCooldown: read('deathChargeCooldown'),
    thrall: read('thrall'),
    thrallCooldown: read('thrallCooldown'),
    markOfDarkness: read('markOfDarkness'),
    markOfDarknessCooldown: read('markOfDarknessCooldown'),
  };
}
