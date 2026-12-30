import { encounterSoundIds, uniqueSoundIds } from './extracted-frame-sounds.json';

/**
 * Every sound id reachable through a cache animation's frame sounds — npc clips, the player's
 * clips and spotanim sequences alike — as extracted by `scripts/extract-frame-sounds.ts`. The
 * trimmed cache keeps them all (`ALL_SOUND_IDS`).
 *
 * `FrameSoundTracker` plays whatever animation is on screen, so nothing hand-maintains which of
 * these a scene uses: an id loads on its first trigger and plays once rendered (the lazy-load path
 * in `AudioEngine.play`), unless the settled scene warmed it ({@link ENCOUNTER_FRAME_SOUND_IDS},
 * {@link SHARED_FRAME_SOUND_IDS}).
 */
export const FRAME_SOUND_IDS: readonly number[] = uniqueSoundIds;

/**
 * Each base encounter's own frame sounds, keyed by base kind (a variant reads its parent's): those
 * of the NPC, LOC and spotanim sequences its render config declares, and its NPC types' idle and
 * walk, as extracted. The player's clips and the lobby's bosses belong to no encounter.
 */
export const ENCOUNTER_FRAME_SOUND_IDS: Readonly<Record<string, readonly number[]>> = encounterSoundIds;

/**
 * The frame sounds no encounter owns: the player's clips, weapon, spell and other global spotanims,
 * thralls, and the lobby's bosses. Few and small (38 sounds, ~3 MiB at cache 2772), but several take
 * 20-30 ms to render cold, so every settled encounter warms them, after its own sounds.
 */
export const SHARED_FRAME_SOUND_IDS: readonly number[] = (() => {
  const owned = new Set(Object.values(encounterSoundIds).flat());
  return uniqueSoundIds.filter((id) => !owned.has(id));
})();
