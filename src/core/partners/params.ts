/**
 * The numbers a partner's strategy decides with, as plain data: what each one means, its default and
 * the range it may take. Every parameter is a whole number, so a set of them is a point on a finite
 * grid that an offline tuner can search and commit as data. The running app only ever reads the
 * committed values.
 */
export interface ParamSpec {
  readonly default: number;
  readonly min: number;
  readonly max: number;
  readonly about: string;
}

export type ParamSpecs = Readonly<Record<string, ParamSpec>>;
export type ParamsOf<Specs extends ParamSpecs> = { readonly [Name in keyof Specs]: number };

/** The defaults with `overrides` on top; an unknown name, or a default or value off the grid, throws. */
export function resolveParams<Specs extends ParamSpecs>(
  specs: Specs,
  overrides: Readonly<Partial<Record<string, number>>> = {},
): ParamsOf<Specs> {
  for (const name of Object.keys(overrides)) {
    if (!Object.hasOwn(specs, name)) throw new RangeError(`no partner parameter '${name}'`);
  }
  return Object.fromEntries(
    Object.entries(specs).map(([name, spec]) => {
      for (const value of [spec.default, overrides[name] ?? spec.default]) {
        if (!Number.isInteger(value) || value < spec.min || value > spec.max) {
          throw new RangeError(`'${name}' must be a whole number from ${spec.min} to ${spec.max}, got ${value}`);
        }
      }
      return [name, overrides[name] ?? spec.default];
    }),
  ) as ParamsOf<Specs>;
}

/**
 * A choice about how a role plays that the user makes, on or off, as the setup shows it. Kept apart from
 * the parameters, which are found by tuning and shown to nobody.
 */
export interface OptionSpec {
  readonly label: string;
  /** What the partner does when this behavior is on. */
  readonly about?: string;
  readonly default: boolean;
}

export type OptionSpecs = Readonly<Record<string, OptionSpec>>;
export type OptionsOf<Specs extends OptionSpecs> = { readonly [Id in keyof Specs]: boolean };

/** The defaults with `choices` on top; an unknown option, or a choice that is not on or off, throws. */
export function resolveOptions<Specs extends OptionSpecs>(
  specs: Specs,
  choices: Readonly<Partial<Record<string, boolean>>> = {},
): OptionsOf<Specs> {
  for (const [id, choice] of Object.entries(choices)) {
    if (!Object.hasOwn(specs, id)) throw new RangeError(`no partner option '${id}'`);
    if (typeof choice !== 'boolean') throw new RangeError(`'${id}' is on or off, got ${String(choice)}`);
  }
  return Object.fromEntries(
    Object.entries(specs).map(([id, spec]) => [id, choices[id] ?? spec.default]),
  ) as OptionsOf<Specs>;
}
