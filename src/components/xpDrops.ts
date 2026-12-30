import type { DisplayTimelineSnapshot } from '../core/displayTimeline';
import { isCoreEvent, type XpSkill } from '../core/events/types';
import { PLAYER_ACTOR_ID } from '../core/players/playerIds';
import type { ReplayDisplayFrame } from '../core/ReplayRecorder';
import { OSRS_TICK_MS } from '../types/simulation';

export const LIFETIME_MS = 2000;
export const FADE_START_FRACTION = 0.8;
export const UNGROUPED_DELAY_MS = 400;
/** Between stacked drops at the native font size. */
export const STACK_SPACING_PX = 26;
/** RuneScape Bold's own pixel size, at which a drop is drawn 1:1. */
const NATIVE_FONT_SIZE_PX = 16;

/** How much larger than native a drop's text, icons and spacing are drawn. */
export function xpDropScale(fontSize: number): number {
  return fontSize / NATIVE_FONT_SIZE_PX;
}

export interface XpDropOptions {
  readonly grouped: boolean;
  readonly speed: number;
  /** Drops stand on their targets, so only drops on one target stack. */
  readonly onTarget?: boolean;
  /** The drops' drawn scale (`xpDropScale`), which their spacing follows. */
  readonly scale?: number;
}

export interface XpDropEntry {
  readonly key: string;
  readonly skills: readonly { readonly skill: XpSkill; readonly amount: number }[];
  readonly predictedHit: number;
  /** The NPC attacked, from the player's `attack_started` just before the drop on its tick. */
  readonly targetId?: string;
  readonly bornAtMs: number;
  readonly startOffsetPx: number;
}

interface Spawn {
  readonly entry: XpDropEntry;
  readonly frameIndex: number;
  readonly order: number;
}

function upperBound(spawns: readonly Spawn[], timeMs: number): number {
  let lower = 0;
  let upper = spawns.length;
  while (lower < upper) {
    const middle = Math.floor((lower + upper) / 2);
    if (spawns[middle].entry.bornAtMs <= timeMs) lower = middle + 1;
    else upper = middle;
  }
  return lower;
}

export class XpDropProjection {
  private history: readonly ReplayDisplayFrame[] | undefined;
  private options: XpDropOptions | undefined;
  private indexedFrames = 0;
  private indexedTail: ReplayDisplayFrame | undefined;
  private readonly eventIds = new Set<number>();
  private readonly spawns: Spawn[] = [];
  private nextOrder = 0;

  sample(snapshot: DisplayTimelineSnapshot, options: XpDropOptions): readonly XpDropEntry[] {
    if (
      this.history !== snapshot.history ||
      this.options?.grouped !== options.grouped ||
      this.options.speed !== options.speed ||
      this.options.onTarget !== options.onTarget ||
      this.options.scale !== options.scale ||
      snapshot.history.length < this.indexedFrames ||
      (this.indexedFrames > 0 && snapshot.history[this.indexedFrames - 1] !== this.indexedTail)
    ) {
      this.history = snapshot.history;
      this.options = { ...options };
      this.indexedFrames = 0;
      this.indexedTail = undefined;
      this.eventIds.clear();
      this.spawns.length = 0;
      this.nextOrder = 0;
    }
    this.indexThrough(snapshot, options);
    const nowMs = snapshot.tick * OSRS_TICK_MS;
    const first = upperBound(this.spawns, nowMs - LIFETIME_MS);
    const end = upperBound(this.spawns, nowMs);
    const visible: XpDropEntry[] = [];
    for (let index = first; index < end; index++) {
      const spawn = this.spawns[index];
      if (spawn.frameIndex <= snapshot.frameIndex) visible.push(spawn.entry);
    }
    return visible;
  }

  private indexThrough(snapshot: DisplayTimelineSnapshot, options: XpDropOptions): void {
    const additions: Spawn[] = [];
    const end = Math.min(snapshot.frameIndex + 1, snapshot.history.length);
    const opening = this.indexedFrames === 0 ? (snapshot.history[0]?.effectContext ?? []) : [];
    for (let frameIndex = this.indexedFrames - opening.length; frameIndex < end; frameIndex++) {
      const frame = frameIndex < 0 ? opening[frameIndex + opening.length] : snapshot.history[frameIndex];
      let attack: { readonly tick: number; readonly targetId: string } | undefined;
      for (const event of frame.events) {
        if (isCoreEvent(event, 'attack_started') && event.sourceId === PLAYER_ACTOR_ID) attack = event;
        if (!isCoreEvent(event, 'xp_drop') || this.eventIds.has(event.eventId)) continue;
        this.eventIds.add(event.eventId);
        const groups = options.grouped ? [event.skills] : event.skills.map((skill) => [skill]);
        for (const [groupIndex, skills] of groups.entries()) {
          if (skills.reduce((sum, skill) => sum + skill.amount, 0) <= 0) continue;
          additions.push({
            frameIndex,
            order: this.nextOrder++,
            entry: {
              key: `${event.eventId}:${groupIndex}`,
              skills,
              predictedHit: groupIndex === 0 ? event.predictedHit : 0,
              ...(attack?.tick === event.tick ? { targetId: attack.targetId } : {}),
              bornAtMs: event.tick * OSRS_TICK_MS + groupIndex * UNGROUPED_DELAY_MS,
              startOffsetPx: 0,
            },
          });
        }
      }
      if (frameIndex >= 0) {
        this.indexedFrames = frameIndex + 1;
        this.indexedTail = snapshot.history[frameIndex];
      }
    }
    if (additions.length === 0) return;
    let earliestMs = Number.POSITIVE_INFINITY;
    for (const spawn of additions) earliestMs = Math.min(earliestMs, spawn.entry.bornAtMs);
    const start = upperBound(this.spawns, earliestMs);
    const tail = this.spawns.slice(start).concat(additions);
    tail.sort((left, right) => left.entry.bornAtMs - right.entry.bornAtMs || left.order - right.order);
    this.spawns.length = start;
    for (const spawn of tail) {
      this.spawns.push({ ...spawn, entry: { ...spawn.entry, startOffsetPx: this.startOffset(spawn.entry, options) } });
    }
  }

  /**
   * How far below the spawn point a drop starts: the first place clear of the ones still showing there.
   * Always under the previous drop, slow drops of a fast weapon would walk down the screen without end.
   */
  private startOffset(entry: XpDropEntry, options: XpDropOptions): number {
    const spacing = STACK_SPACING_PX * (options.scale ?? 1);
    // Every drop rises at one speed, so a place that is clear now stays clear.
    const showing: number[] = [];
    for (let index = this.spawns.length - 1; index >= 0; index--) {
      const earlier = this.spawns[index].entry;
      const ageMs = entry.bornAtMs - earlier.bornAtMs;
      if (ageMs >= LIFETIME_MS) break;
      if (options.onTarget && earlier.targetId !== entry.targetId) continue;
      showing.push(earlier.startOffsetPx - (ageMs / 1000) * options.speed);
    }
    let offset = 0;
    for (const place of showing.sort((left, right) => left - right)) {
      // A hair under the spacing, so rounding cannot close a gap that just fits.
      if (place - offset > spacing - 0.001) break;
      offset = Math.max(offset, place + spacing);
    }
    return offset;
  }
}
