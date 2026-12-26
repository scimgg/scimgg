import type { ActorId } from '../../core/actors/types';
import type { EncounterSnapshot } from '../../core/encounters/snapshot';
import type { PartnerState } from '../../types/simulation';
import { type AnimationSystem, CLIENT_CYCLES_PER_TICK } from './animation';
import type { ReplayEffectSourceFrame } from './replayEffectContext';
import type { ReplayEffectDestination } from './replayEffectIndex';
import { describePlayerPrimaryEvents, type PlayerPrimaryClip, type PlayerPrimaryCue } from './replayPrimaryCues';
import {
  type PrimaryCue,
  type PrimarySample,
  type PrimarySpec,
  primaryPhase,
  ReplayPrimaryIndex,
} from './replayPrimaryIndex';

type Track = {
  readonly cues: PrimaryCue<PlayerPrimaryCue>[];
  readonly primaries: ReplayPrimaryIndex<PlayerPrimaryCue, PlayerPrimaryClip>;
};

/** `partner` in `partners`, or undefined. The one lookup by id, live and in replay. */
export function partnerIn(partners: readonly PartnerState[] | undefined, actorId: ActorId): PartnerState | undefined {
  return partners?.find((partner) => partner.id === actorId);
}

/**
 * The partners' animation cues in a replay's history, in frame order: what `playerPrimaryTimeline` is to
 * the user. Frames without partners cost and hold nothing.
 */
export class PartnerTimeline {
  private readonly tracks = new Map<ActorId, Track>();

  append({ state, events }: ReplayEffectSourceFrame, frameIndex: number): void {
    if (!state.partners || events.length === 0) return;
    for (const { id, equipment } of state.partners)
      for (const cue of describePlayerPrimaryEvents(events, equipment, id))
        this.track(id).cues.push({ frameIndex, tick: cue.tick, value: cue });
  }

  /** The attack, eat, flinch or shove clip `actorId` plays at `destination`. */
  primary(
    actorId: ActorId,
    destination: ReplayEffectDestination,
    metadata: object,
    resolve: (cue: PlayerPrimaryCue) => PrimarySpec<PlayerPrimaryClip> | null,
  ): PrimarySample<PlayerPrimaryClip> | null {
    return this.tracks.get(actorId)?.primaries.sample(destination, metadata, resolve).primary ?? null;
  }

  private track(actorId: ActorId): Track {
    let track = this.tracks.get(actorId);
    if (!track) {
      const cues: PrimaryCue<PlayerPrimaryCue>[] = [];
      track = { cues, primaries: new ReplayPrimaryIndex(cues) };
      this.tracks.set(actorId, track);
    }
    return track;
  }
}

/** RuneLite gameval `AnimationID.HUMAN_DEATH`; zuk-facts-spec.md, "Outcomes". */
export const PLAYER_DEATH_SEQ_ID = 836;
/**
 * Ticks from a player's HP reaching 0 to their death animation: 3 in both recorded deaths
 * (docs/encounters/zuk-facts-spec.md "Outcomes", t1285 to t1288; fortis-colosseum-facts-spec.md 1.5,
 * B:3403 to B:3406).
 */
export const PLAYER_DEATH_DELAY_TICKS = 3;
/**
 * Ticks from the death animation to the dead player leaving: 4 in both (t1288 to t1292, B:3406 to
 * B:3410). The clip itself cannot say: its last frame, the body on the ground, is 20000 cycles long.
 */
export const PLAYER_DEATH_CLIP_TICKS = 4;

export type PartnerLife =
  | { readonly kind: 'standing' }
  | { readonly kind: 'dying'; readonly clip: PrimarySample<PlayerPrimaryClip> }
  /** Its death clip is over: nothing of it is drawn. */
  | { readonly kind: 'gone' };

const STANDING: PartnerLife = { kind: 'standing' };
const GONE: PartnerLife = { kind: 'gone' };

type MortalPartner = Pick<PartnerState, 'id' | 'alive' | 'diedTick'>;

/**
 * The last tick `encounter` keeps a dead partner's body in the fight, where its own rules say: it may publish
 * `bodyLastTick` on that partner's entry in its state's `partners`. Undefined otherwise.
 */
function bodyLastTickOf(encounter: EncounterSnapshot | undefined, actorId: ActorId): number | undefined {
  if (!encounter || !('partners' in encounter.state)) return undefined;
  return encounter.state.partners?.find(({ id }) => id === actorId)?.bodyLastTick;
}

/**
 * Whether a partner's body is still in the fight at `cycle`: through the last tick `encounter` says it is, else
 * until its death clip is over.
 */
export function isPartnerPresentAt(partner: MortalPartner, cycle: number, encounter?: EncounterSnapshot): boolean {
  if (partner.alive) return true;
  if (partner.diedTick === undefined) return false;
  const lastTick = bodyLastTickOf(encounter, partner.id);
  const goneTick =
    lastTick === undefined ? partner.diedTick + PLAYER_DEATH_DELAY_TICKS + PLAYER_DEATH_CLIP_TICKS : lastTick + 1;
  return cycle < goneTick * CLIENT_CYCLES_PER_TICK;
}

/**
 * Whether a partner still stands at `cycle`, is falling, or has gone. `deathClip` is null where there
 * is none to play (the 2D view, which draws no models), and then it goes as it would fall, unless `encounter`
 * keeps the body in the fight ({@link isPartnerPresentAt}). The clip's last frame, the body on the ground, holds
 * for as long as that.
 */
export function partnerLife(
  partner: MortalPartner,
  cycle: number,
  deathClip: () => PlayerPrimaryClip | null,
  encounter?: EncounterSnapshot,
): PartnerLife {
  if (partner.alive) return STANDING;
  if (partner.diedTick === undefined || !isPartnerPresentAt(partner, cycle, encounter)) return GONE;
  const elapsed = cycle - (partner.diedTick + PLAYER_DEATH_DELAY_TICKS) * CLIENT_CYCLES_PER_TICK;
  if (elapsed < 0) return STANDING;
  const clip = deathClip();
  if (!clip) return bodyLastTickOf(encounter, partner.id) === undefined ? GONE : STANDING;
  const duration = PLAYER_DEATH_CLIP_TICKS * CLIENT_CYCLES_PER_TICK;
  return { kind: 'dying', clip: { clip, duration, ...primaryPhase(0, elapsed) } };
}

/** The death clip `system` holds, as a primary clip. */
export function playerDeathClip(
  system: AnimationSystem | null,
  load: (system: AnimationSystem, seqId: number) => PlayerPrimaryClip['sequence'] | null,
): PlayerPrimaryClip | null {
  const sequence = system && load(system, PLAYER_DEATH_SEQ_ID);
  return sequence ? { sequence, kind: 'death' } : null;
}
