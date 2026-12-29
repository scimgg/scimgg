import { useLayoutEffect, useState } from 'react';
import { useDisplayTimeline } from '../contexts/DisplayTimelineContext';
import type { ReplayDisplayFrame } from '../core/ReplayRecorder';
import { OSRS_TICK_MS } from '../types/simulation';
import { FADE_START_FRACTION, LIFETIME_MS, type XpDropEntry, XpDropProjection } from './xpDrops';

export interface XpDropRow {
  el: HTMLDivElement | null;
  readonly drop: XpDropEntry;
  transform: string;
  opacity: string;
  generation: number;
}

/**
 * Where a group of drops is drawn. Declare it once, outside render or memoized: a new one rebuilds
 * the rows.
 */
export interface XpDropPlacement {
  /** Whether this group draws the drop. */
  readonly includes: (drop: XpDropEntry) => boolean;
  /** The row's CSS transform with the drop `offsetPx` below its spawn point; null hides it. */
  readonly transform: (drop: XpDropEntry, offsetPx: number) => string | null;
  /** Called when the place itself moves, between clock updates. */
  readonly subscribe?: (listener: () => void) => () => void;
}

function dropOpacity(ageMs: number): string {
  const fadeAge = ageMs / LIFETIME_MS;
  return fadeAge <= FADE_START_FRACTION
    ? '1'
    : String(Math.max(0, 1 - (fadeAge - FADE_START_FRACTION) / (1 - FADE_START_FRACTION)));
}

function paint(row: XpDropRow): void {
  if (!row.el) return;
  row.el.style.transform = row.transform;
  row.el.style.opacity = row.opacity;
}

/**
 * The drops on screen at the displayed clock. Animation is direct-DOM from an imperative
 * subscription to the timeline (no per-frame React renders), matching how DraggablePanel and the
 * drag live-follow already work.
 */
export function useXpDropRows({
  enabled,
  grouped,
  speed,
  onTarget,
  scale,
  placement,
}: {
  enabled: boolean;
  grouped: boolean;
  speed: number;
  onTarget: boolean;
  /** The drops' drawn scale, which their stacking follows; `speed` does not. */
  scale: number;
  placement: XpDropPlacement;
}): readonly XpDropRow[] {
  const [rows, setRows] = useState<readonly XpDropRow[]>([]);
  const timeline = useDisplayTimeline();

  // Projection changes rebuild the rows; React updates their text and icons.
  useLayoutEffect(() => {
    if (!enabled || !timeline) return;
    const projection = new XpDropProjection();
    const options = { grouped, speed, onTarget, scale };
    // `XpDropEntry.key` is unique only within one recording: every run numbers
    // its events from the same seed, so a loaded replay's first attack shares a
    // key with the last run's and must not inherit its row data.
    const nodes = new Map<string, XpDropRow>();
    let history: readonly ReplayDisplayFrame[] | undefined;
    let generation = 0;

    const draw = (): void => {
      let membershipChanged = false;
      const snapshot = timeline.getSnapshot();
      generation += 1;
      if (snapshot) {
        if (snapshot.history !== history) {
          history = snapshot.history;
          membershipChanged = true;
          nodes.clear();
        }
        const nowMs = snapshot.tick * OSRS_TICK_MS;
        for (const drop of projection.sample(snapshot, options)) {
          if (!placement.includes(drop)) continue;
          let node = nodes.get(drop.key);
          if (!node) {
            node = { el: null, drop, generation, transform: '', opacity: '' };
            nodes.set(drop.key, node);
            membershipChanged = true;
          }
          node.generation = generation;
          const ageMs = nowMs - drop.bornAtMs;
          const transform = placement.transform(drop, drop.startOffsetPx - (ageMs / 1000) * speed);
          if (transform !== null) node.transform = transform;
          node.opacity = transform === null ? '0' : dropOpacity(ageMs);
          paint(node);
        }
      }
      for (const [key, node] of nodes) {
        if (node.generation !== generation) {
          nodes.delete(key);
          membershipChanged = true;
        }
      }
      // React alone owns the rows; clock-only updates just paint their existing refs.
      if (membershipChanged) setRows([...nodes.values()]);
    };

    draw();
    const unsubscribeTimeline = timeline.subscribe(draw);
    const unsubscribePlacement = placement.subscribe?.(draw);
    return () => {
      unsubscribeTimeline();
      unsubscribePlacement?.();
      setRows([]);
    };
  }, [enabled, timeline, grouped, speed, onTarget, scale, placement]);

  return rows;
}

/** A row's ref: seeds it at the latest displayed age before paint, including a seek mid-flight. */
export function attachXpDropRow(row: XpDropRow, el: HTMLDivElement | null): void {
  row.el = el;
  paint(row);
}
