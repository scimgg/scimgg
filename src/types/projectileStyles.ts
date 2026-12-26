/**
 * Whose projectiles a boss's are drawn as, shared by Vardorvis Additions and Whisperer Additions. Both plugins they mirror
 * list the same spotanims: Vardorvis Projectiles' `Style` (BSD-2, InfernoStats/vardorvis-projectiles
 * c5571a568c5bce98e9243761ab5df9d89b1473db, `VardorvisProjectilesConfig.java`) and DT2 Boss Utilities' `WhispererStyle`
 * (BSD-2, DominickCobb-rs/DT2-Boss-Failure e6792347a8f36bc3e70943f8ba10b478232c5172, `dt2pbfConfig.java`).
 */
export type ProjectileStyle = 'inferno' | 'cox' | 'tob' | 'toa';

/** Each style's ranged and magic replacement spotanims. */
export const PROJECTILE_STYLES: readonly {
  readonly value: ProjectileStyle;
  readonly label: string;
  readonly ranged: number;
  readonly magic: number;
}[] = [
  { value: 'inferno', label: 'Inferno', ranged: 1378, magic: 1380 },
  { value: 'cox', label: 'CoX', ranged: 1343, magic: 1341 },
  { value: 'tob', label: 'ToB', ranged: 1607, magic: 1606 },
  { value: 'toa', label: 'ToA', ranged: 2241, magic: 2224 },
];

/** Every replacement, for a render config to load (and so the trimmed cache to keep). */
export const PROJECTILE_REPLACEMENT_SPOT_ANIM_IDS: readonly number[] = PROJECTILE_STYLES.flatMap(
  ({ ranged, magic }) => [ranged, magic],
);

/** Each style's swaps for a boss's own ranged and magic projectiles: the same map object for a style every time. */
export function projectileSwapsByStyle(own: {
  readonly ranged: number;
  readonly magic: number;
}): ReadonlyMap<ProjectileStyle, ReadonlyMap<number, number>> {
  return new Map(
    PROJECTILE_STYLES.map(({ value, ranged, magic }) => [
      value,
      new Map([
        [own.ranged, ranged],
        [own.magic, magic],
      ]),
    ]),
  );
}

/** A stored style, or `fallback` for anything else. */
export function parseProjectileStyle(value: unknown, fallback: ProjectileStyle): ProjectileStyle {
  return PROJECTILE_STYLES.find((style) => style.value === value)?.value ?? fallback;
}
