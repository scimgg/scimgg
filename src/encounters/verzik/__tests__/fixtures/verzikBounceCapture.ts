// Private Normal Mode capture A, 20261206-173933-Verzik-Vitur.jsonl, t20–25.
// Positions below are in template-region tiles. The displayed player is still
// at the old tile when the new true tile and sequence first appear.
export const VERZIK_BOUNCE_CAPTURE = {
  windupSequenceId: 8116,
  windupTick: 20,
  impactTick: 21,
  from: [34, 25],
  walk: [35, 25],
  to: [37, 22],
  facing: 1536,
  sequenceId: 1157,
} as const;

// E, 20261207-183752-Verzik-Vitur_4.jsonl, t44–45. The slide here is straight west.
export const VERZIK_WEST_BOUNCE_CAPTURE = {
  ...VERZIK_BOUNCE_CAPTURE,
  windupTick: 44,
  impactTick: 45,
  from: [30, 25],
  walk: [29, 25],
  to: [27, 25],
  facing: 512,
} as const;

// N, 20261213-124239-Verzik-Vitur_13.jsonl, t132–133. The player is
// under the east edge of the footprint and the stomp sends them five tiles east.
export const VERZIK_UNDERNEATH_STOMP_CAPTURE = {
  ...VERZIK_BOUNCE_CAPTURE,
  windupTick: 132,
  impactTick: 133,
  from: [33, 26],
  walk: [33, 26],
  to: [38, 26],
  facing: 1536,
} as const;
