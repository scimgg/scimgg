import { MAX_REPLAY_SNAPSHOT_ENTRIES, MAX_REPLAY_SNAPSHOT_NPCS, ReplaySafetyError } from './replaySafety';

export const REPLAY_TAKEOVER_LIMITS = {
  maxActions: 16_384,
  maxNpcs: 2 * MAX_REPLAY_SNAPSHOT_NPCS,
  maxSpawns: MAX_REPLAY_SNAPSHOT_ENTRIES,
  maxNpcTicks: 2 * MAX_REPLAY_SNAPSHOT_ENTRIES,
  maxTicks: 65_536,
  /**
   * One per living simulated partner per tick. Each decides again, at 3 to 4 ms a tick on a desktop for Yama's
   * roles against 0.2 for the rest of the tick, and the page waits. This is ten minutes beside one
   * partner, more than twice the longest whole fight measured, and up to about 5 seconds of waiting.
   */
  maxPartnerTicks: 1_024,
} as const;

export type ReplayTakeoverLimits = { readonly [Key in keyof typeof REPLAY_TAKEOVER_LIMITS]: number };

/** What {@link ReplayTakeoverWork.checkPrefix} reads of a recorded frame. */
interface PrefixFrame {
  readonly actions: readonly unknown[];
  readonly state?: { readonly partners?: readonly { readonly alive: boolean }[] };
}

export class ReplayTakeoverWork {
  readonly limits: ReplayTakeoverLimits;
  frameIndex = 0;
  private actions = 0;
  private spawns = 0;
  private npcTicks = 0;
  private ticks = 0;
  private partnerTicks = 0;
  private inTick = false;
  private failure: ReplaySafetyError | undefined;

  constructor(limits: Partial<ReplayTakeoverLimits> = {}) {
    this.limits = { ...REPLAY_TAKEOVER_LIMITS, ...limits };
    for (const limit of Object.values(this.limits)) {
      if (!Number.isSafeInteger(limit) || limit < 0) throw new ReplaySafetyError('takeover-work-limit');
    }
  }

  private check(actual: number, limit: number): void {
    if (this.failure) throw this.failure;
    if (!Number.isSafeInteger(actual) || actual > limit || actual < 0) {
      this.failure = new ReplaySafetyError('takeover-work-limit', {
        ...(Number.isSafeInteger(actual) ? { actual } : {}),
        limit,
        frameIndex: this.frameIndex,
      });
      throw this.failure;
    }
  }

  /** Refuses a prefix over the limits before any of it is played, as far as its frames tell. */
  checkPrefix(frames: readonly PrefixFrame[], throughFrameIndex: number): void {
    this.check(throughFrameIndex, Math.min(frames.length - 1, this.limits.maxTicks));
    let actions = 0;
    let partnerTicks = 0;
    for (let index = 1; index <= throughFrameIndex; index++) {
      this.frameIndex = index;
      actions += frames[index].actions.length;
      this.check(actions, this.limits.maxActions);
      // Whoever was alive after the tick before is the one who decided this one.
      partnerTicks += frames[index - 1].state?.partners?.filter(({ alive }) => alive).length ?? 0;
      this.check(partnerTicks, this.limits.maxPartnerTicks);
    }
    this.frameIndex = 0;
  }

  recordAction(): void {
    this.check(this.actions + 1, this.limits.maxActions);
    this.actions++;
  }

  admitNpcs(currentCount: number, addedCount: number): void {
    this.check(currentCount + addedCount, this.limits.maxNpcs);
    this.check(this.spawns + addedCount, this.limits.maxSpawns);
    if (this.inTick) this.check(this.npcTicks + addedCount, this.limits.maxNpcTicks);
    this.spawns += addedCount;
    if (this.inTick) this.npcTicks += addedCount;
  }

  beginTick(npcCount: number, partnerCount: number): void {
    this.check(this.ticks + 1, this.limits.maxTicks);
    this.check(this.partnerTicks + partnerCount, this.limits.maxPartnerTicks);
    this.check(this.npcTicks + npcCount, this.limits.maxNpcTicks);
    this.ticks++;
    this.npcTicks += npcCount;
    this.partnerTicks += partnerCount;
    this.inTick = true;
  }

  endTick(): void {
    this.inTick = false;
  }

  getStats() {
    return {
      actions: this.actions,
      spawns: this.spawns,
      npcTicks: this.npcTicks,
      partnerTicks: this.partnerTicks,
      ticks: this.ticks,
    };
  }
}
