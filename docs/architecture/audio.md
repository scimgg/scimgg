# Audio

Two independent sound paths share one [`AudioEngine`](../../src/audio/AudioEngine.ts). Which ids
play, and the capture evidence for them, is in the [sound-ID audit](audio-sound-ids.md).

## Frame sounds

Sounds baked into cache `SeqType` frames; they never cross the wire, so no packet capture can
confirm or deny one.

- `SeqType.decodeOpcode()` fills `frameSounds` from opcodes 13/14. Skeletal sequences (rev ≥ 226)
  decode opcode 13 as the skeletal id, so their sparse frame sounds come from opcode 14 only; not
  every sequence has any.
- NPC clips carry their `SeqType` on `AnimClipRef.seqType`; the player's `AnimationSequence` does
  not, so `collectActorFrameStates()` looks it up via `loadPlayerSeqType(seqId)`.
- [`FrameSoundTracker`](../../src/audio/FrameSoundTracker.ts) plays the sounds on frames crossed
  since its last per-actor cursor, for actor clips **and spotanim sequences**, so anything the
  renderer animates needs no event rule (adding one double-plays). Located sounds attenuate on the
  `area` channel; others play flat on `sfx`. After a seek, `silentSync()` re-anchors cursors without
  playing.
- Driven by the base `SceneCompositor.build()` once per frame, after the final pose, for every scene
  built with a tracker (`configureEncounterScene`). A paused, discontinuous or rebuilt frame only
  calls `silentSync()`. NPC clips and encounter effects reach `extracted-frame-sounds.json` through
  `scripts/extract-frame-sounds.ts`, which collects every seq the render configs declare
  (`collectDeclaredNpcSeqIds`), the cache idle and walk each loaded NPC type falls back to without
  an override (`collectLoadedNpcTypes` through `npcBaseSeqIds`, as the renderer resolves them), and
  the sequence of every effect they declare (`collectDeclaredSpotAnimIds`);
  `frameSoundManifest.test.ts` fails when any is missing. `npm run check:cache-runtime` plays its
  scenes' frame sounds against the trimmed cache and fails on one the trim dropped.

## Event sounds

The base `SceneCompositor.build()` hands the displayed frame's events not yet played (its own
`lastPlayedAudioEventId` cursor) to [`EventAudioPlayer`](../../src/audio/EventAudioPlayer.ts), not
while replay is paused.
[`useAudioManager`](../../src/hooks/useAudioManager.ts) builds the player with every encounter's rules
(`encounterAudioRules()`, each a row's optional `audioRules` in [`presentationModules.ts`](../../src/encounters/presentationModules.ts))
and the core rules last. `useEventAudioScope` resolves the displayed kind's presentation module
(a variant resolves to its parent's) and hands the player only those rules, then core's
(`setDispatchRules`). Once the scene settles, those rules' sounds, the encounter's frame
sounds and shared frame sounds [warm in idle time](audio-synth.md). A sound that is not
ready can still load on first play.
Replacing the displayed scene, including reloading the same kind, discards queued replay cues and
stops scheduled or playing voices. Lookup stops at the first rule that returns something other than
`pass`, so an encounter can override a core sound, but never another encounter's. Zuk's rules and gating decisions are in
[Zuk policy: presentation](../encounters/zuk-policy.md#presentation).

Shape rules from the captures:

- `synth_sound` is non-positional, full volume, `sfx` channel. Only `sound_area` (a rule passing
  `position`) is attenuated, on the `area` channel. Most combat sounds are the former.
- `delay` is in client cycles (30 = 1 tick) and belongs on the rule, not rounded away.
- Attenuation ([`attenuation.ts`](../../src/audio/attenuation.ts)) is linear over Manhattan distance
  with one tile forgiven, out to the sound's own `range`. A Euclidean stand-in keeps diagonal sources
  audible past the cutoff. The curve is our approximation, not sourced.

## Simulated partners

The user never hears a partner's action as their own. What a partner does in the arena sounds from where
it happens, by the same distance rules as any `sound_area`; its interface is silent.

- **Event sounds.** A rule is the user's alone unless it sets `heardFromPartners`. The event's `actorId`,
  or else its `sourceId`, says whose it is. A sound the rule does not place comes from the partner's tile
  (range 15), and one whose place is unknown is dropped rather than played flat.
- **What only its player sees, only they hear.** Yama's Shadow Crash is each player's own, and shown to no
  one else. A partner's `fireball_spawned` carries an `actorId`, so the default drops it, and its graphics
  are not drawn, so they have no frame sounds.
- **An attack at several players** is one event and one cast, so it sounds once. Yama's impacts are frame
  sounds with a range of their own (10), so each is heard from the player it lands on.
- **Frame sounds.** `PartnerActors.frameSoundStates` adds a partner's attack and cast clips and marks the
  graphic it wears. Such a state is `otherPlayer`: a sound without a range, flat for the user, gets a place
  and range 15.

| Partner's | Heard | From |
|---|---|---|
| Weapon and spell sounds, specials included | Yes | Its tile; an arrival or impact, the target (range 10) |
| Splash | Yes | The target (range 10) |
| Self-cast spell (Mark of Darkness, Death Charge) | Yes | Its tile |
| Kill with Scatter ashes | Yes | Its tile: the event has no place of its own |
| Attack, cast and worn-graphic frame sounds | Yes | Its drawn center |
| Death | Yes | The tile it fell on |
| Damage and block sounds on it | No | Recorded only for the local player's own splats |
| Prayers, food, potions, equipping, pickups, heart, Redemption, Death Charge payout, effects fading | No | |
| Walk, eat, flinch, shove and graphic clips | No | |

Boss sounds do not depend on whom the attack is aimed at.

## Replay cue timing

During replay `EventAudioPlayer` uses `ReplayTimeline.timeMs` (game-relative replay time, not the
geometry tick clamped at the final pose). Delayed sounds get deadlines from event tick plus delay in
an ordered pending array, so a frame with no due sound is a constant-time check. Live sounds keep
the Web Audio delay path.

- Ordinary pause keeps future onsets and calls `AudioEngine.pausePlayback()`, which stops native
  sources but retains buffer offsets / remaining start delays; `resumePlayback()` recreates sources
  from them without copying buffers, suspending the context, a RAF loop, or duplicate play events.
  Continuation shares the 32-voice cap.
- Seek, exit, timeline replacement, master mute, focus mute and disposal discard pending cues and
  continuation. A cue muted at launch is not queued for unmuting; loads/decodes from before a pause
  cannot start after it.
- On natural completion, remaining onsets go to `AudioEngine` with remaining delay ÷ playback speed,
  after the renderer acknowledges the final playhead. Seeking into a sound that never played does
  not reconstruct it.

## AudioEngine

- The `AudioContext` is created on the first `play()` (user-gesture requirement).
- Sounds come from a `SoundBufferLoader` and are loaded on first use. The app's loader renders them
  from the runtime game cache ([sound-effect synthesizer](audio-synth.md)). A sound the loader
  reports unavailable is not requested again; a failed load is retried on the next play.
- `playGeneration` bumps on every `stopAll()` / `dispose()`, so an in-flight load or decode never
  starts after a seek, pause or exit.
- Gain chain: per-sound gain → `sfx`/`area` → master → destination. `MAX_SIMULTANEOUS_SOUNDS` = 32.
- Settings `masterVolume`, `sfxVolume`, `areaVolume` (0–1) and `muteWhenUnfocused` persist via
  `usePersistedSettings`; master 0 stops all sources immediately.

No audio files ship. Each sound is synthesized in the browser from its cache index-4 patch by
[`src/audio/synth/`](../../src/audio/synth/); subtle filter or envelope differences from the native
client may remain. OSRS has no stereo panning.
