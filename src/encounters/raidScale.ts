import type { EncounterRouteQueryCodec } from '../core/encounters/types';
import type { MechanicsConfig } from '../types/simulation';

/**
 * How large a raid the fight is made for: its bosses' health, levels and hits. The user may choose one larger than the
 * party, as a raid can be in the game, so it is never who is in the fight: a rule about that asks for the players.
 *
 * An encounter that has one declares its largest (`EncounterControls.maxRaidScale`), lists {@link RAID_SCALE_KEY} in its
 * `runStartMechanicsKeys` and resolves it once, in `configureRunStart`.
 */

/** The choice as mechanics hold it, a whole number in digits. Absent is Auto: the number of players. */
export const RAID_SCALE_KEY = 'raidScale';

/** The scale the user chose, or null for Auto, which anything that is not a scale up to `maxScale` reads as. */
export function chosenRaidScale(mechanics: Readonly<Partial<MechanicsConfig>>, maxScale: number): number | null {
  return parseRaidScale(mechanics[RAID_SCALE_KEY], maxScale);
}

/** The scale of a run that opens with `players` in it: the chosen one, and never below their number. */
export function effectiveRaidScale(
  mechanics: Readonly<Partial<MechanicsConfig>>,
  players: number,
  maxScale: number,
): number {
  return Math.max(players, chosenRaidScale(mechanics, maxScale) ?? 0);
}

const SCALE_PARAM = 'scale';

/** `?scale=<number>` for a chosen scale; one that cannot be read opens on Auto. */
export function raidScaleRouteQuery(maxScale: number): EncounterRouteQueryCodec {
  return {
    params: [SCALE_PARAM],
    read: (search) => {
      const asked = search.get(SCALE_PARAM);
      if (asked === null) return null;
      return { [RAID_SCALE_KEY]: parseRaidScale(asked, maxScale)?.toString() };
    },
    write: (mechanics) => {
      const chosen = chosenRaidScale(mechanics, maxScale);
      return chosen === null ? '' : `${SCALE_PARAM}=${chosen}`;
    },
  };
}

function parseRaidScale(value: unknown, maxScale: number): number | null {
  if (typeof value !== 'string' || !/^[1-9]\d*$/.test(value)) return null;
  const scale = Number(value);
  return scale <= maxScale ? scale : null;
}
