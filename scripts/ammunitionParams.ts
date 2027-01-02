import type { AmmoType } from '../src/data/equipmentCatalog';
import type { ParamsMap } from '../src/rs/config/Type';
import { PARAM_RANGED_STRENGTH_AMMO } from '../src/types/equipmentStats';

/** The Ranged level an item needs: 50 on the magic shortbow and amethyst arrows, 60 on the dark bow and dragon arrows. */
const PARAM_RANGED_LEVEL = 23;
/**
 * Unnamed in the cache. Read off the items that carry it: a launcher and everything it fires share one value, which no
 * other launcher has. Not every launcher or piece of ammunition carries it.
 */
const PARAM_AMMO_TYPE = 1562;
const AMMO_TYPES: ReadonlyMap<unknown, AmmoType> = new Map([
  [3, 'arrow'],
  [5, 'bolt'],
  [-6, 'javelin'],
  [-7, 'bolt rack'],
  [-8, 'atlatl dart'],
]);

/** What `equipment.json` keeps of a bow, crossbow or piece of ammunition for `ammoCompatibility.ts`. */
export interface AmmunitionFacts {
  readonly ammoType?: AmmoType;
  readonly rangedLevel?: number;
  /** A launcher with Ranged Strength in the ammunition's own param makes its own shots: the crystal and revenant bows. */
  readonly firesOwnAmmo?: true;
}

export function readAmmunitionFacts(
  item: { readonly slot: string; readonly category?: string },
  params: ParamsMap | undefined,
): AmmunitionFacts {
  const launcher = /^(?:bow|crossbow)$/i.test(item.category ?? '');
  if (params === undefined || !(launcher || item.slot === 'ammo')) return {};
  const ammoType = AMMO_TYPES.get(params.get(PARAM_AMMO_TYPE));
  const rangedLevel = params.get(PARAM_RANGED_LEVEL);
  return {
    ...(ammoType === undefined ? {} : { ammoType }),
    ...(typeof rangedLevel === 'number' ? { rangedLevel } : {}),
    ...(launcher && Number(params.get(PARAM_RANGED_STRENGTH_AMMO) ?? 0) > 0 ? { firesOwnAmmo: true as const } : {}),
  };
}
