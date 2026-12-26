import type { Coordinate } from '../../types/simulation';
import type { SpecialKind } from './constants';
import type { VolleyPattern } from './volley';

export interface WhispererState {
  readonly volleyPattern: VolleyPattern;
  /** Specials begun, of eight. */
  readonly specialsUsed: number;
  /** The special under way, from her teleport. */
  readonly special: SpecialKind | null;
  readonly enraged: boolean;
  readonly sanity: number;
  /** The player is in the Shadow Realm. */
  readonly shadowRealm: boolean;
  /** On the way between the realms: the view is dark. */
  readonly crossing: boolean;
  /** The blackstone fragment can be used. */
  readonly fragmentReady: boolean;
}

export interface SeedVisual {
  readonly tile: Coordinate;
  readonly light: boolean;
}

export interface WhispererVisuals {
  /** Corrupted seeds still standing. */
  readonly seeds: readonly SeedVisual[];
}
