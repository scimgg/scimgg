# Replay Recording

Local recording keeps per-track capture limits in [`capture.ts`](../../src/replay/format/capture.ts), enforced by [`ReplayCaptureBudget`](../../src/core/ReplayCaptureBudget.ts), and records truthful cutoff metadata. Work bounds for reconstruction live in [`replaySafety.ts`](../../src/core/replaySafety.ts). Combat frames, events, actions, damage history, and clicks are never thinned to fit.

## Mouse storage and playback

- Replay movement storage keeps only the latest observation per 60 Hz simulation-time bucket, plus protected anchors: first/final position, click pins, stationary arrival/departure, visibility transitions, and coordinate-context boundaries. Live input handling is unaffected. Resampling never restores an already-truncated track.
- Playback binary-searches mouse, click, and presentation tracks. It interpolates only between visible positions at most 50 ms apart, never before the first position, through hidden samples, or across presentation/coordinate boundaries. `breakBefore: true` on a sample marks a coordinate discontinuity that pixel coordinates cannot reveal.
- Clicks are exact, ordered occurrences. At a shared timestamp the last click sets the cursor position; every click marker is kept.

## Clips

- [`clipReplayData`](../../src/replay/replayClip.ts) cuts an inclusive frame range from a recording into a new `ReplayRecorderData`. Frames keep their absolute engine snapshots; every track, the damage log and capture cutoffs are rebased so the clip starts at 0 ms, with the layout, modifiers, camera and any open menu at the cut injected as opening samples. The whole range returns the recording unchanged.
- `ReplayRecorderData.clip` records what the cut changed: `sourceStartFrame` (cumulative across re-cuts), `durationMs` (the last included frame boundary, so click tails do not extend it) and the `openingClicks` still animating at the first instant. Only a clip with `sourceStartFrame` 0 still holds its run's start; any other is mid-run (`ReplayRecorder.isMidRunClip`), and `forkAt` refuses it.
- The first frame's `effectContext` keeps the effect-relevant history before the cut ([`createReplayEffectContext`](../../src/replay/replayClipContext.ts)): each earlier frame's positions, the NPC fields in [`ReplayEffectContextNpc`](../../src/render/core/replayEffectContext.ts), its effect, chat and XP events, and the primary cues its encounter snapshot described. Stationary frames with nothing to show collapse into one entry through `throughTick`, unless a queued death falls on one (its `deathAnimationTick`), which starts a new entry. It keeps every earlier frame rather than a fixed lookback, because effects whose lifetime comes from cache metadata can outlast any fixed window. A re-cut extends the context it already carries.
