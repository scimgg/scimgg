import { WHISPERER_SPOTANIMS } from '../encounters/whisperer/constants';
import { COLUMN_NPC_ID, COLUMN_SHADOW_NPC_ID } from '../npcs/whisperer/adds';
import { PROJECTILE_STYLES, type ProjectileStyle, projectileSwapsByStyle } from './projectileStyles';
import { NO_SCENE_DISPLAY_EDITS, type SceneDisplayEdits } from './sceneDisplayEdits';

/**
 * Whisperer Additions: what is drawn at the Whisperer, and nothing that reaches the fight or a recording.
 *
 * - Projectile style draws her volley's ranged (2444) and magic (2445) shots as another boss's on the same flight: each
 *   shot keeps its style, its prayer and its impact. It mirrors DT2 Boss Utilities' "Whisperer projectiles" (BSD-2,
 *   DominickCobb-rs/DT2-Boss-Failure e6792347a8f36bc3e70943f8ba10b478232c5172,
 *   `whispererUtils/WhispererProjectileSwapper.java`), its `Default` style, leaving them as they are, included.
 * - Pillar hitpoints, our own, writes the hitpoints left on each pillar of her Screech over its health bar, so only
 *   in the Shadow Realm: outside it neither may show.
 */
/** Another boss's projectiles, or her own. */
export type WhispererProjectileStyle = ProjectileStyle | 'default';

export interface WhispererAdditionsOptions {
  readonly pillarHitpoints: boolean;
  readonly projectileStyle: WhispererProjectileStyle;
}

/** CoX, as Vardorvis Additions starts. */
export const DEFAULT_WHISPERER_ADDITIONS_OPTIONS: WhispererAdditionsOptions = {
  pillarHitpoints: true,
  projectileStyle: 'cox',
};

export const WHISPERER_PROJECTILE_STYLES: ReadonlyArray<{
  readonly value: WhispererProjectileStyle;
  readonly label: string;
}> = [{ value: 'default', label: 'Default' }, ...PROJECTILE_STYLES];

const SWAPS_BY_STYLE: ReadonlyMap<WhispererProjectileStyle, ReadonlyMap<number, number>> = projectileSwapsByStyle(
  WHISPERER_SPOTANIMS,
);
const PILLAR_NPC_TYPE_IDS: ReadonlySet<number> = new Set([COLUMN_NPC_ID, COLUMN_SHADOW_NPC_ID]);

/** What the plugin changes in the drawn scene, or nothing while it is off (`null`). */
export function whispererDisplayEdits(options: WhispererAdditionsOptions | null): SceneDisplayEdits {
  if (!options) return NO_SCENE_DISPLAY_EDITS;
  const { pillarHitpoints, projectileStyle } = options;
  const none = NO_SCENE_DISPLAY_EDITS;
  return {
    ...none,
    projectileSpotAnims: SWAPS_BY_STYLE.get(projectileStyle) ?? none.projectileSpotAnims,
    hpTextNpcTypeIds: pillarHitpoints ? PILLAR_NPC_TYPE_IDS : none.hpTextNpcTypeIds,
  };
}

export function parseWhispererAdditionsOptions(value: unknown): WhispererAdditionsOptions {
  const source = typeof value === 'object' && value !== null ? (value as Record<string, unknown>) : {};
  const defaults = DEFAULT_WHISPERER_ADDITIONS_OPTIONS;
  return {
    pillarHitpoints: typeof source.pillarHitpoints === 'boolean' ? source.pillarHitpoints : defaults.pillarHitpoints,
    projectileStyle:
      WHISPERER_PROJECTILE_STYLES.find(({ value: style }) => style === source.projectileStyle)?.value ??
      defaults.projectileStyle,
  };
}
