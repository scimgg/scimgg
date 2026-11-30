import { uniqueSoundIds } from './extracted-frame-sounds.json';

/**
 * Every sound id reachable through a cache animation's frame sounds — npc clips, the player's
 * clips and spotanim sequences alike — as extracted by `scripts/extract-frame-sounds.ts`.
 *
 * Warmed as one set rather than per encounter because nothing declares ownership of these:
 * `FrameSoundTracker` plays whatever animation is on screen. A hand-maintained per-encounter list
 * goes stale the moment someone adds an animation and forgets it. An id that is not warm yet loads on
 * its first trigger and plays once rendered (the lazy-load path in `AudioEngine.play`).
 */
export const FRAME_SOUND_IDS: readonly number[] = uniqueSoundIds;
