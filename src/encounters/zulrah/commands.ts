import type { ZulrahStyle } from '../../npcs/zulrah/zulrah';

/**
 * Practice aids. `force-tanzanite-styles` fixes the styles of tanzanite's next attacks, in order, so a
 * tutorial demo can cue the right prayer on a known tick. Each roll is still drawn, so the attacks after
 * the forced ones roll as an unforced run would.
 */
export type ZulrahEncounterCommand = {
  readonly encounter: 'zulrah';
  readonly type: 'force-tanzanite-styles';
  readonly styles: readonly ZulrahStyle[];
};

export const ZULRAH_TANZANITE_MAGIC_THEN_RANGE_COMMAND = {
  encounter: 'zulrah',
  type: 'force-tanzanite-styles',
  styles: ['magic', 'range'],
} as const satisfies ZulrahEncounterCommand;
