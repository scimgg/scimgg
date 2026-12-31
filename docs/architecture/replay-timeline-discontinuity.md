# Replay Timeline Discontinuity

Render and audio components build transient cross-tick state assuming a contiguous forward tick
stream. Replay breaks that (scrub back, jump forward, pause, enter/exit, takeover), leaving stale
future effects or missing in-flight ones. The base `SceneCompositor` classifies every tick
transition and drives one uniform reset for every encounter.

## Classifier

[`detectTimelineDiscontinuity(prev, next)`](../../src/render/scene/timelineDiscontinuity.ts) returns
`'rewind' | 'forward-jump' | 'timeline-change' | null`:

- `timeline-change` wins, and only once a previous key existed; the first frame never resets.
- `rewind`: tick moved back. `forward-jump`: skipped more than one tick. Same tick and `tick + 1`
  return `null`, so normal playback never hitches.
- `paused` is deliberately not an input: a held frame must not reset repeatedly.

A new key on a tick already drawn must not play that tick's movement again. `PlayerMotion` places the
player as far into the tick as the clock is, with only the rest of the route left to walk: a tick that
is over leaves them standing where it ended. Where training cuts between ticks, the arrival tick is
shown finished ([Watch in detail](./training.md#watch-in-detail)).

`RenderContext.timeline?: ReplayTimeline` carries `{ timelineKey, paused, timeMs? }`. The viewports
supply the replay key or `'live'`; it changes on live↔replay, engine swap (takeover) and scene
load. Surfaces without a descriptor (lobby, 2D) still get tick-based rewind/jump detection.

## Reset registry

`SceneCompositor` runs the classifier at the top of `build()`, before `getUnprocessedEvents()`, and
rewinds both the render cursor (`lastProcessedEventId`) and audio cursor
(`lastPlayedAudioEventId`) to `-1`, so the landed frame's own events are consumed again. Scene
transitions use the same registry; it is the only reset path.

Participation is registration: an encounter compositor calls
`this.registerTransientReset(name, (reason) => ...)` in its constructor after `super()` for each
piece of transient cross-tick state. An unregistered piece of transient state is the one way to get a
stale-on-seek bug. Closures receive only the `DiscontinuityReason`; reconstruction happens in the
normal per-frame update from snapshots, never inside a reset.

Base participants clear encounter visuals (including `NpcInstanceManager` death fades,
attack-trigger dedup and each instance's `NpcAnimationController`, plus `NpcVisualTracker.snap()`),
event and frame audio, the encounter cues and NPC animation clock, and the primary NPC's death
spotanim. Yama registers `yama-effects` (wave, attack, fireball, void-flare instances) and
`yama-overlays`; the Inferno and Sol Heredit scenes need nothing beyond the base. The Yama overlay reset exists because replay
frames share one cumulative damage log: a `DamageHistoryEntry` keeps object identity across frames,
so a reference-keyed fade set would wrongly suppress an overlay that must reappear after seeking back.

## Replay clock and transport

- Viewport interpolation reads `ReplayFrameStore.playheadMs`; never reconstruct sub-tick progress
  from wall time or reset it on pause. The 3D player still uses `PlayerVisualTracker` (turning,
  animation-blocked movement, route backlog) advanced by elapsed replay time; seeks seed a snapshot
  pose, not the live tracker's private backlog. A step of one tick looks like playback by its ticks, so
  every step, jump and scrub also changes `ReplayFrameStore.getSeekRevision` (`markSeek`).
- History holds lean snapshots without cumulative damage history; presentation uses the matching
  committed frame's restored damage log, including during scrub previews.
- Registered viewports acknowledge consumed ticks via the frame store. Transport waits before
  advancing past an unconsumed tick and re-anchors its wall-time origin while held (no catch-up
  burst); a multi-tick RAF gap or hidden document pauses playback. Seek/load epochs reject stale
  acknowledgments; natural completion waits for the final playhead acknowledgment. Rendererless
  surfaces bypass the gate.
- Camera playback step-holds observations: deduplicated samples do not establish a motion onset, so
  interpolating towards the next one invents movement. Cursor capture keeps a committed anchor plus a
  pending latest observation within its time/displacement budget; clicks and visibility/frame-space
  changes delimit coalescing. Capacity enforcement never thins accepted history.
- Animation clocks do not advance while `replayPaused`, so held or seeked frames hold their pose.

## Capture coverage

[`ReplayCaptureBudget`](../../src/core/ReplayCaptureBudget.ts) applies per-track entry limits and a
shared 64 MiB UTF-8 JSON budget to ancillary capture (limits and provenance types:
[`capture.ts`](../../src/replay/format/capture.ts)). Accounting updates only the appended/replaced
entry, never serializing the recording on input. Combat frames, actions, events and damage history
are outside the budget and keep recording; this is not a heap guarantee or duration limit.

An exhausted track keeps its accepted history and publishes an immutable `stoppedAtMs` with an
entry/byte-limit reason; coverage is exclusive at that timestamp. Playback hides unavailable cursor,
click, menu and held-input tracks, drops an unavailable recorded layout, and falls back to per-tick
camera snapshots after the continuous track stops. An omitted oversized marker snapshot stays empty
(never the viewer's markers); a later replacement that does not fit leaves the accepted snapshot in
force. The Replay control and replay bar show capture notices.

The overlay snapshot (`ReplayOverlays`) is one per recording: the markers, and the settings of the
plugins that change what the scene shows.
[`REPLAY_PLUGIN_POLICY`](../../src/data/replayPluginPolicy.ts) says for every plugin whether it is
recorded; input, sound, camera, rendering and the viewer's own HUD are not. The destination tile
changes through the fight, so it is on each frame (`ReplayUiState.destinationTile`).

- **Only what was shown.** `projectReplayOverlays` records an empty list for hidden markers, NPC
  highlights and inventory tags, keeping the flag that hid them, and leaves out the text of hidden
  labels. Labels that show are recorded, so anyone given the recording reads them.
- **Freeze.** The snapshot follows the player's changes until the fight starts: the player's first
  `attack_started`, or the first `hit_applied` that damages them. An attack only asked for, a 0 hit
  and damage to anyone else do not count. The recorder latches this for the run, so a phase jump
  does not lift it, and a fork or load reads it again from the frames it keeps. After it, the
  snapshot only gains the default outlines of NPC types seen for the first time, and not while NPC
  Highlights are hidden.
- **Ownership.** Take Over and Practice hand the snapshot to the viewer: the original recorder's is
  dropped with its bytes and status, and the viewer's takes its place. One that does not fit the
  budget leaves the recording without overlays, never with the original ones. A failed takeover
  changes nothing.
- **Untrusted input.** `ReplayRecorder.load` parses the plugin settings with their strict wire schema
  first. A group that does not parse is dropped and the rest of the recording loads. Playback without
  plugin settings, as in recordings from before they were carried, uses the viewer's own.

Playback only shadows the viewer's settings while the recording is on screen; it never writes them.
Display options that are part of the encounter's mechanics (Vardorvis' axe true tiles) are drawn from
each frame's recorded mechanics, by design also in older recordings without plugin settings.

Forking strictly before a cutoff reopens the track; at or after it does not erase the gap.
Export/load preserves provenance and cutoffs, and loading requires the capture metadata. Fresh
recordings mark the overlay snapshot `not-recorded` until a run starts with one, and every other
track `bounded-v1`.

Each recorded frame can carry the engine's `dpsProjection`, captured once at recording. Practice's Stats
and the DPS overlay consume that, never the viewer's live engine; recordings without it show no
theoretical projection.

## Recorded menus

[`replayMenu.ts`](../../src/core/replayMenu.ts) is a callback-free open/update/close log. Opens
whitelist-copy labels and two-level entries; updates carry only geometry and hover. Live capture
records main/submenu top-left positions relative to the game frame, plus scale. `ReplayFrameStore`
builds a shared-entry timeline once per menu-track identity and binary-searches it. The menu
renders passively (no listeners or focus targets); live context menus are blocked during replay.
Recorded menus suppress synthetic hover beneath them; viewer tooltips remain. Losing menu or
layout coverage hides the menu rather than showing stale state.

## Reconstruction after a seek

Reset first, then rebuild from snapshots and indexed history. Reconstruction never advances the
simulation or dispatches historical events to audio; frame-sound trackers silently synchronize
(including on late readiness). Unavailable cache assets retry on held frames without changing the
recorded origin. `ReplayEffectIndex` is the one history index: player effects and primaries, the
encounter cues every scene's cue player restores, and, in the same append pass, a scene's own
`ReplayFrameReader` if it keeps one (Yama's `YamaReplayIndex`); each is described below.

- Player tile position and effect state carried in the snapshot (e.g. Yama waves and fireballs) are
  snapshot/tick-derived.
- [`ReplayEffectIndex`](../../src/render/core/replayEffectIndex.ts) restores player projectiles,
  impacts and graphics, and Yama's index his cast/impact effects, from their original event clocks, with
  historical targets from `ReplayActorHistory`. Repeated seeks use binary/lifetime-window lookups,
  not prefix scans.
- NPC despawn-timer bars (currently the Yama void flare) derive from the snapshot's
  `targetableFromTick`, `despawnTick` and `despawnTimerLeadTicks` (`npcDespawnTimerRatio`); recent
  indexed explosion/destruction events restore explosions.

**Player and Yama primaries.** `ReplayEffectIndex` indexes player primary cues, and Yama's index his
body triggers, in the single append pass; `ReplayPrimaryIndex` resolves them into accepted primaries and
binary-searches per destination. A rejected low-priority cue never becomes an origin. Player lookup
uses the event's weapon and attack kind (the owning frame's equipment as weapon fallback and for
block). Consume, block and self-cast cues keep event order and the final attack follows them,
matching the live deferred attack flush; consume restoration keeps the unarmed pose and
weapon/shield hiding. Yama shares the live trigger descriptor and NPC duration, priority and delay
rules, including its secondary melee clip: live, the trigger starts on the NPC clock at its tick;
in replay, his timeline is restored after the clock reaches the destination. `restorePrimaryAt` restores only primary phase and
fractional client-cycle remainder; the next render updates the mesh once without advancing it
again. Timelines invalidate with animation-metadata identity.

**Encounter cues.** `ReplayRecorder.getDisplayFrames()` exposes the frame array as a readonly
state/events projection; `ReplayFrameStore` keeps that identity across playhead updates, and
`RenderContext.replayHistory` supplies it with the inclusive displayed index (future frames are
never inputs). `ReplayEffectIndex.cues` (`EncounterCueIndex`) indexes every `encounter_visual` batch
in the same append pass, and the scene's `EncounterCuePlayer` takes from it what a destination owes:
flights through their exclusive end, graphics still playing or pending, and clips not yet started,
which a restored presentation hands to live play. The scene rebuilds the cues on the first
history-backed display, a changed history identity, or a discontinuity; history-identity changes run
the full base registry before event cursors are consumed, so same-tick replacements also clear
player graphics, projectiles and overlays. Recordings in older encounter shapes are converted as
`ReplayRecorder.load` reads them, so the index only sees today's. `ProjectileFlight.updateReplay` steps only an active flight's horizon from
`ReplayActorHistory`, keeping integer-cycle state and sampling the final fractional step without
committing it, so coarse and fine presentation share one trajectory. Historical NPC positions mirror
`NpcInstanceManager` (exact tick boundary uses current position; positive fractions interpolate
previous to current); player positions follow the snapshot's previous position and path.

Every scene presents its NPCs on one clock, the displayed client cycle. Each actor's
`ReplayDeferredPrimaryIndex` admits cues through the displayed frame and cycle, processes due cues
in start order, and rebuilds its sweep when seeking backward. A queued cue is checked again when it
becomes due. `restoreDeferredReplayAnimation`
restores primary and canonical base phase without updating historical meshes, excludes cues before
spawn, holds destination movement constant, and starts a walking clip at the earlier of the first
due cue or 50 client cycles after spawn. On a 3D replay frame, snapshot corpses are posed at the
destination, at their exact age from their local `despawnTick`, so continuous playback ends a corpse
on the cycle a seek would. After a rebuild or a history-backed 2D display, the still-visible pruned
corpses are restored on the first 3D frame whose cues are synced, before NPC meshes are queued. In
3D, every encounter's replay presentation waits until each
NPC type its render config declares and each effect (its `spotAnimIds` and the primary NPC's death
effect) has settled (`SceneCompositor.encounterAssetState`: loaded or failed, which is not proof of
usable geometry), retrying without latching; a 2D view never
waits. While it waits the cue player holds nothing and the frame sounds sync silently; corpses and an
encounter's own timelines, which need no cue assets, are still posed. The player's thralls load in every scene with the encounter's assets (`src/render/scene/thrallRenderConfig.ts`) but are not waited for: a replay of a fight without a thrall must not hold for, or be marked unavailable by, their assets, so a thrall shown before its type or graphics settle appears once they have.

**Clip openings.** A clip ([replay recording](./replay-recording.md#clips)) starts mid-fight, so what
was already in flight at its first frame lives in that frame's `effectContext`. `ReplayEffectIndex`
appends those context frames first, at negative frame indexes, so they keep their absolute cue times
and the clip's own frames still start at index 0. A context frame standing for several stationary
ticks gives `ReplayActorHistory` its `throughTick`, and an encounter reader takes its NPC primaries
from `npcPrimaries`, since the context keeps no encounter snapshot. A death from before the cut keeps
its `deathAnimationTick` and `deathCause`, so it falls when, and as, it did in the whole recording. The chat log and XP drop
projections read the same context once, before frame 0, so the clip opens with the lines and drops
already showing.

**Limits.** These are canonical tick-origin reconstructions, not recordings of the render loop:
original RAF arrival offsets, free-running idle/movement phase, full player locomotion backlog and
display-rate homing are not recorded, so exact original phase and bit-identical 30/60/144 Hz
trajectories are not promised. Live playback is unaffected.

## Plugin display data

Plugins derive output from the displayed simulation, never a private recording. `GridProviders`
selects live or recorded `SimulationState` for snapshot consumers (health bars, infoboxes,
attack/tick counters). Plugins needing time or history use
[`useDisplayTimeline`](../../src/contexts/DisplayTimelineContext.tsx): `getSnapshot()` returns the
displayed `state`, absolute interpolated `tick`, `history` reference and inclusive `frameIndex`;
`subscribe()` notifies only on change. It owns no clock, RAF, event bus or serialized data. Without a
renderer, live display advances at committed tick boundaries.

- Current values from `state`; progress and animation age from `tick` (ms = `tick * OSRS_TICK_MS`).
- History-dependent output from recorded events bounded by `frameIndex`, indexed incrementally.
- Capture new observations only when existing facts cannot express them. Exact Prayer Flick Helper
  click/arrival stamps and manual Zuk timer actions are unavailable; tick-level prayer state must not
  impersonate them.

The [XP projector](../../src/components/xpDrops.ts) derives staggered births and stack offsets from
`xp_drop` events, and each drop's target from the player's `attack_started` before it on the same
tick. On seek it queries them at their original ages; grouping, rise speed and showing drops on their
target stay viewer preferences. Animated consumers subscribe imperatively and update existing DOM nodes. Do not
put per-frame clock values in the broad React context or replay events on the live `tickBus`, which
drives tutorials and other live side effects. Reset derived indexes and keyed UI when history
identity changes, even if tick numbers/event ids repeat.

A loaded recording's history must not become live-run history on ordinary exit: exit uses `startRun`
after releasing the live intro, successful Take Over keeps its validated forked prefix, and reset
clears a loaded recording unless a fresh live run already replaced it.

## Tests

[`timelineDiscontinuity.test.ts`](../../src/render/scene/__tests__/timelineDiscontinuity.test.ts)
covers the classifier and [`timelineReset.test.ts`](../../src/render/scene/__tests__/timelineReset.test.ts)
registry dispatch. A new participant needs a case that seeks past its state and asserts it cleared.
Live/replay comparisons should check the same displayed time across seek versus continuous playback,
pause, preview and history replacement, that repeated seeks do not re-read old event arrays, and
that replay navigation never advances the live engine.
