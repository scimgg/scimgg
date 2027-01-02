# Rendering

[`SceneCompositor`](../../src/render/scene/SceneCompositor.ts) orchestrates each frame and owns the
shared renderers, the NPC clock, the encounter cue player, the event cursor and the timeline-reset
registry. It is a complete encounter scene by itself; encounter compositors (`YamaSceneCompositor`,
`InfernoSceneCompositor`, `ColosseumSceneCompositor`) extend it only for their own presentation.
One that also draws from its own semantic events routes them through `onEncounterEvents()` (Yama
does; the Inferno and Sol need not). Effect controllers live in
[`src/render/effects/controllers/`](../../src/render/effects/controllers/); encounter-owned animated
LOCs go through [runtime scene objects](scene-objects.md); projectile kinematics are in
[projectile motion](projectile-motion.md).

## Frame order

`SceneCompositor.build()`:

1. **Discontinuity check**, with only the simulated partners placed before it: on a rewind, forward jump or
   timeline change, run the transient reset registry *before* any event is consumed
   ([Replay timeline discontinuity](replay-timeline-discontinuity.md)).
2. **Event ingestion**: live visuals take new events via `getUnprocessedEvents()`
   (`lastProcessedEventId`) and hand them to the cue player, controllers and `onEncounterEvents()`;
   history-backed cues come from the replay index. Event audio takes the displayed frame through
   its own `lastPlayedAudioEventId` while unpaused.
3. **NPC poses**: instances sync, NPCs turn and the NPC clock advances to the displayed cycle
   (frozen while `replayPaused`); replay restores poses and corpses.
4. **Draw**: renderers emit commands into the `RenderQueue`, sorted by optional `zIndex`; NPC meshes
   are queued only after their final pose.
5. **Frame audio** syncs to the final poses (silently on a paused or rebuilt frame).

### Tracing scene startup

Open the app with `?logLevel=debug&logCategories=Renderer` and filter the browser console for
`Startup`. The viewport logs elapsed time at each asset load boundary, before building and
submitting the first frame, and when the renderer returns. A frame can be drawn before the
assets are ready, so look for `startup complete` on the first **ready** frame. Even without
debug logging, the live frame error names the stage that threw.

The trace distinguishes preparing effect meshes (which can rebuild an instancing atlas) from
queuing them for upload. Neither step confirms an upload, and a return from `renderer.render()`
does not mean the GPU has finished. If the player load returns without a drawable model, the
trace reports it as unavailable and the scene still waits for it.

The trace is local to the page. If the browser terminates the process, a log that stops at one
step cannot by itself tell you why.

## Simulated partners

Every simulated partner in `SimulationState.partners` is drawn as an ordinary opaque player: its own body, pose,
gear, graphics, prayer icon, hitsplats and health bar by the live player's rules, and its name at its
feet (in 2D, a dot with the name under it). `PartnerActors`
([`src/render/partner/`](../../src/render/partner/)) owns them, creating one per id the state lists and
dropping it, body and graphic included, once it no longer does. With none, each step returns at once.

- **Not the ghost.** A partner is part of the simulation; the ghost is a drawing. They share only
  `OwnedPlayerBody` ([`src/render/player/`](../../src/render/player/OwnedPlayerBody.ts)), which owns one
  body's model, gear loads, animation controller, matrix and mesh id. A replaced or dropped body's mesh
  id is never drawn again, so the renderer evicts its buffers.
- **The same code as the user.** Given the same tiles, facing, target, gear and events, a partner is
  drawn exactly as the user would be, live and in replay
  ([`partnerParity.test.ts`](../../src/render/partner/__tests__/partnerParity.test.ts) holds them equal
  every frame). [`PlayerMotion`](../../src/render/core/playerMotion.ts) moves one player: the viewport has
  one for the user, and `PartnerActors` has one per partner, moved by the same `RenderContext.motionClock`.
  [`PlayerEventClips`](../../src/render/player/playerEventClips.ts) plays one player's live clips. Neither
  knows whose player it has; what only the user has (the countdown walk) is an optional input.
- **Replay clips.** `ReplayEffectIndex` keeps the partners' animation cues in a `PartnerTimeline`, as it
  keeps the user's in `playerPrimaryTimeline`. The 2D view has no motion clock: it places partners by
  `recordedPlayerVisual`, which crosses a tick's path within that tick, as it does the user.
- **Whose event it is.** `eventPlayerActorId` (`src/core/players/playerIds.ts`) is the one reader of a
  player event's optional `actorId`; without one the event is the user's. The user's body never plays a
  partner's animation or graphic.
- **One player in a place.** As in the game, only one of several players standing in the same place is drawn, and the
  user before any partner. A covered partner has no body and no graphic on it; its name stays and its projectiles fly. Its clips and graphics
  play on undrawn, so they show at their own time when it steps out.
- **What only its player sees.** The user is not shown a partner's Shadow Crash, as in the game:
  `visibleCrashSets` (`FireballController.ts`) is where every drawing of a crash gets its sets.
- **An attack at several players.** `attackTargetIds` (`src/core/events/types.ts`) reads everyone an
  `attack_started` is at. The attacker's own clip and cast play once; what lands on a player plays on each.
- **Where an actor is.** `resolveAttachedActor`, `createActorVisualPositionResolver`, NPC facing and
  `ReplayActorHistory` all resolve a partner id to its drawn position. Partners are placed before NPCs
  turn, because an NPC may be fighting one.
- **Death.** The death clip starts 3 ticks after HP reaches 0 and the body goes 4 ticks later, both from
  recorded player deaths (`partnerTimeline.ts`). In 2D, which plays no clips, it goes when it would fall. An
  encounter whose boss goes on attacking the body says how long: `bodyLastTick` on the partner's entry in its
  state's `partners`, the last tick the body is there. The 3D view, the 2D view and the minimap then all keep it
  through that tick. The Great Olm does (8 ticks after the lethal hit); Yama, which ignores a dead partner at
  once, does not. A shot already in the air may land after the body has gone.
- **Depth.** `Mesh3DCommand.playerBody` groups the sorted pass by body: one body's color, the effects over
  it and its depth all draw before the next body's, so players occlude each other. The user's is drawn
  first and wins exact ties on a shared tile.
- **Minimap.** [`Minimap`](../../src/components/Minimap.tsx) moves the user and each partner with a
  `PlayerMotion` of its own. Live it has its own clock and reads only the state; in a replay it takes the
  frame and playhead the 3D view does, so it holds, steps and scrubs with it. Clips never hold it back. A
  partner is a white dot under the user's marker until its body goes (`isPartnerPresentAt`).
- Partners are never in hit testing, hover, menus or camera follow.

## The ghost actor

The scene has one presentation-only secondary actor slot, the ghost
([`src/render/ghost/`](../../src/render/ghost/)): a translucent second player drawn from recorded
per-tick facts beside the live player. Both viewports take it as the optional `ghostActor` input
(`GhostActorInput`); when it is absent the scene does no extra work.

- The renderer owns the input type and never imports its producer. Today the producer is training,
  which adapts an example performance to it ([Training framework](training.md#presenters)).
- It is drawn only. It is never in simulation state, hit testing, hover, menus, camera follow, frame
  or event audio, or any recording.
- Its frame is the one of the displayed whole tick plus the input's `tickOffset`; the live player's
  presentation clock only plays that frame's movement, so a held tick never shows the next frame. It
  uses the same interpolation rule and animation lookups as the live player, and shares only
  immutable assets with it. Its pose, model data, mesh and gear loads are its own; a new `identity` rebuilds them, and a load
  that finishes for an old identity is dropped.
- The whole body is translucent, including faces the live player draws opaque. On the live player's
  tile it keeps its true tile, fades further, and the tile is outlined.
- The body is one `depthPrepass` command. `PicoGLRenderer` draws it after every other translucent
  command, whatever their origin distances: first its depth alone into the shared depth buffer, then
  its color where a fragment lies at that depth (`GEQUAL` under the reversed Z). This gives one
  blended surface per pixel only for faces at distinct depths. Coplanar faces at the winning depth
  may each blend, and a fragment tied with depth already in the scene may show although the depth
  draw wrote nothing there. Drawing last keeps its depth from hiding later translucent content, but
  it may tint a translucent effect that is actually nearer the camera. Avoiding all of these would
  need private depth and color storage composited afterwards, which the ghost does not have.
- It may carry click crosses and footprint marks, drawn by the scene. `clickCrosses: false` draws
  the body without its crosses (training's reference ghost).
- It may speak: the input's `speech` lines show over its head in the overhead text style, by the same
  displayed ghost tick as its frame, above its prayer icon (and in 2D above its label), faded with it.
  A line is drawn only; it is never chat, an event, a sound or a recording.

## Spotanim playback and flight

Immutable baked frames can share storage for constant face bias and alpha, and for attributes
that match the preceding frame bit for bit within the same opaque or transparent bucket.
Posed geometry and the writable output of transparent sorting stay separate.

[`spotAnimPlayback.ts`](../../src/render/effects/spotAnimPlayback.ts) is the stateless playback path
for Yama casts/impacts, player graphics, player projectile impacts and encounter cue graphics. It schedules
start and expiry in native client cycles, avoiding fractional-tick boundary drift; only the
renderer's `oneShot` request converts to game ticks. Controllers supply stable instance ids, asset
ids, original start cycles (including delays), transforms, style and height policy; the helper
returns `pending | active | unloaded | expired` and removes stale draws. Loading and retention stay
adapter-owned: Yama drops unloaded effects, player graphics/impacts retain them, the cue player
retains only future unloaded graphics. The cue player uses a zero-duration cache-length fallback
(also for history pruning); the other adapters use three ticks.

On Apple touch devices, the Sol scene enables conservative off-screen rejection for its three
ground melee puff graphics. `SpotAnimRenderer` may omit their commands only when their all-frame
bounds, placed by the normal model matrix, lie wholly outside one of the current camera's side
clip planes. Near/far planes are not tested because the shaders bias clip-space depth. Missing or
nonfinite bounds and skeletal poses keep their draws. Instances, playback, frame sounds, render
centers, events and replay data are unaffected; the view is scoped to one scene build. This is
not a density cap: wide views can keep every puff, and visible blending work is unaffected. The
prepared Shield diagnostic uses the same platform-dependent scene builder.

[`ProjectileFlight`](../../src/render/effects/ProjectileFlight.ts) owns true flight playback
(motion, re-aiming, orientation, animation looping). It does not own cast/impact lifetimes, event
scheduling, asset loading or replay-history selection.

### Ground graphic depth

OSRS paints a model over the floor it stands on, so a cache graphic may model its floor disc at
height 0 or a few units below it. Under a depth test such a face ties with, or sinks under, the
terrain and any type-22 ground decorations level with it, and flickers or disappears.

A **ground graphic** is one whose style sets `ground: true` (`SpotAnimStyle`): its transform stands
it on the floor. `SpotAnimRenderer` then:

- lifts it by the larger of its sequence height offset (SeqType opcode 16, when its height mode
  honors it) and its sunken floor disc (`sunkenFloorDiscDepth`) plus its transform's
  `groundClearance`, how far the visible floor stands above where it was placed (0 unless an
  encounter declares `groundGraphicReceivers`, below). A disc is the visible (alpha at
  least 0.01), level, upward-facing triangles at one depth, at most `SUNKEN_FLOOR_DISC_MAX_DEPTH`
  (4) units under the origin, that cover at least 1/64 tile² in a single frame; the deepest over
  the baked frames counts. The deepest substantial discs measured in the cache are 3 units down
  (Leviathan's rubble and rocks); geometry meant to stay under the floor, such as Vardorvis's
  spikes, starts 5 or more units down. Stray slivers, like two triangles in one of the Elder maul
  special's 23 frames, do not count. Skeletal effects are not measured.
- draws it with `GROUND_GRAPHIC_TIE_BREAK_DEPTH_BIAS` unless the style sets `depthBias`: 32 D24
  window-depth steps, `32 * 2 / (2^24 - 1)` NDC, toward the camera. A command bias is added to NDC z
  unscaled (`gl_Position.z += u_zBias * w`), so its pull grows with the square of the distance:
  about 0.02, 0.14 and 0.56 OSRS units at 5, 15 and 30 tiles (`faceBiasDepth.test.ts`). Only
  geometry that close in front of the graphic can lose to it. `FLOOR_EFFECT_DEPTH_BIAS` (`0.0005`)
  pulls about 72 units at 30 tiles and about 2 at 5.

Who marks a graphic as ground:

- `EncounterCuePlayer`: a cue graphic at height 0 whose scene style sets no `depthBias` (an explicit
  0 counts as set), on a tile, on a tracked `actor` or `attached` to a player or NPC: at height 0 all
  of them stand where the floor is. It also switches the cue to `heightOffsetMode: 'sequence'`. An
  actor's clearance is that of the tile under its center. Flights and raised cues keep `'actor'` mode
  and the scene's style.
- `PlayerGraphicController`: a player graphic at height 0, keeping `'actor'` mode. It rides the
  player's model lift, so that much less clearance is left for its disc.
- `ProjectileController`: an impact at height 0 on its target's ground, keeping its mode.
- `FireballController` and `dukeEffects`: the floor effects they place on the terrain.

Representative cases; `spotAnimRenderPolicy.test.ts` pins every measured effect's offset and disc:

| Effect | Offset, disc | Result |
| --- | --- | --- |
| Olm's bolt and pool 1356, 1363; Sunfire 2698; Duke's icicles 2439–2443 | +4 to +9, 0 | The offset clears the disc |
| Vardorvis's crack warning 2510; Yama's falling rock 3262 | +5, 1 | The offset clears the disc |
| Mark of Darkness 1852, Death Charge 1854/3288, the staff impacts 2811–2813 | 0, 1 | Lifted 1 onto the disc |
| Demonbane casts and hits, Duke's orb burst 379, Zuk's sparks 659 | 0, 0 | Tie-break only |
| Verzik's magic impact 1581, tornado hit 1602; Leviathan's tornado hit 2507, on a player | +5, +8, +8; 0 | A 0.74 tile² face level with the player's feet: the offset clears the floor, the raised edges (3) of Verzik's floor tiles, and Leviathan's slabs and walls |
| Leviathan's tile graphics: rocks 2475–2480 (+5, disc up to 3), landings 2473 and 2504 and rubble 2474 (0, disc up to 3), beam 2503 (0, 0), orb marker 1446 (+8, 0) | — | Ground graphics with the slabs' (4) or walls' (7) clearance |
| Verzik's blood impact 1592; the Leviathan's flashes 2481–2486, 2493, 2494, 2505; the enraged Warden's aura 2219 | +5, +5, +6; no disc | Raised by their offset, with no face level with the floor (skeletal ones: in the rest pose) |
| Every other height-0 graphic on an actor: Verzik's yellow protection 1597, Olm's portals 1359/1360 and crystal aura 246, Duke's bolt impact 2435, Vardorvis's tendrils 2523–2525 and head tells 2549/2550, Grimspike's throw 1219, Amascut 2229–2231, Sol 2666–2668, 2676, 2688, the Leviathan's stun 2379, the Doom's own | 0; no disc | Tie-break only |
| Leviathan's Smoke Blast wave 2495–2502 | 0, 0 | Kept: `floorSpotAnimIds` and `FLOOR_EFFECT_DEPTH_BIAS`, pending an in-game check |
| Raised tile cues: Colosseum's crystal beams and impact 2689–2697 (height 128), bee jar 2707 (height 1); Olm's crystals 1353, 1358, 40 and Water Strike's splash 95; Leviathan's pathfinder arrival 2298 (height 124) | — | Drawn where they are sent, unbiased |
| Olm's other douse splashes 122, 137, 163, 1460 (height 32), which reach 17 to 133 units under the floor | — | Kept: the scene's `FLOOR_EFFECT_DEPTH_BIAS` |

Leviathan stands everything at `PLATFORM_TOP` (104), the height the client places it at, but the
slabs' visible tops are 106–108 and the walls' (the platform's outer edge and the pool's rim) 111,
7 over the rim's bridge surface too. `EncounterRenderConfig.groundGraphicReceivers` gives each of
those LOCs a clearance over that placement, 4 for the slabs and 7 for the walls, and a ground
graphic on a tile holding one lifts its disc by the largest. Actors, flights, picking, raised
graphics and the simulation stay at `PLATFORM_TOP`. The rubble LOC (47590), whose base plane is 6
up, is a plain `sceneMesh` with no decal bias.

Rejected alternatives:

- Biasing the terrain back: ground decorations level with a disc tie as well, and geometry within
  the bias margin under the floor, such as feet or spike bases, would show through it.
- `polygonOffset`: its constant term's step is implementation-dependent, and its slope term grows
  on a floor seen at a grazing angle.
- Changing the near/far planes or depth mode: the renderer is already reversed-Z, and these faces
  are truly coplanar, so this is not a precision problem.
- Detecting level faces in every model: a projectile's level faces are in the air.

#### Actor and floor-decal biases

NPC models and encounter floor LOCs are not ground graphics, but the same rule holds. A face level
with the floor gets `GROUND_GRAPHIC_TIE_BREAK_DEPTH_BIAS`. A face clear of the floor needs no bias.
No constant bias can hide geometry that is truly buried or raised decorations, because its pull
grows with distance. An NPC's `depthBias` covers its whole model, so it is set only where some
posed frame of a configured clip has a visible, level, upward face of at least 1/64 tile² at its
feet. A LOC's level faces are measured over the terrain under it, after contouring and its
sequence's height offset. `floorDepthBias.cache.test.ts` pins every case below on the pinned cache.
`GROUND_DECAL_DEPTH_BIAS` (`0.0001`) stays the `groundDecal` default, which the tile grid also uses.

| Model | Measured | Bias |
| --- | --- | --- |
| Sol 12821 | Shield slam 10885: 1.71 tile² at his feet; arena flat, undecorated | Tie-break |
| Inferno/Zuk blob 7693, its children 7694–7696, ranger 7698/7702, Jad 7700/7704 | Translucent glow or shadow at the feet (0.49–12.6 tile²); the Inferno floor is flat and its clutter stripped | Tie-break |
| Inferno/Zuk mager 7699/7703 | Glow at the feet (5.6), 1–4 under for a few attack frames, 14 under in death | Tie-break; the glow hides in those frames |
| Inferno pillar collapse 7710 | Rubble at the feet (7.85), 0.8 at 1–2 under | Tie-break |
| Nibbler 7691, meleer 7697, Yt-HurKot 7701/7705, Jal-MejJak 7708 | No floor face | None |
| Verzik 8371–8375, tornado 8386, Nylocas 8381–8385 | Translucent shadow at the feet (0.75–23.5 tile²; Ischyros and Toxobolos also 2.1 one unit under) on floor tiles level at 0 | Tie-break |
| Verzik's throne 8380, pillars 8377/8378 | Throne's opaque base at bridge height over unconfirmed floor; pillars have no floor face | None |
| Sol's molten sand 50746, modifier pool 50743 | Level faces at +1 (static and every despawn frame), and at +2/+3; nothing faces up below the floor | Tie-break |
| Acid pool 30032 (Olm, Duke) | Level face at +4 on flat floors; decoration faces tie at +4 and tops reach +9 (Olm) and +31 (Duke) | Tie-break |
| Yama's glyph hint 56335/6/8/9 | Translucent faces at +4/+8 (sequence +3) over static glyph 56337's translucent +4; decorations reach +14 | Tie-break; opacity and lift kept |
| Zulrah's cloud 11700 | Contoured volume, at least 7.5 over the terrain and above the decorations at every site | `sceneMesh`, none |
| Verzik's web 32734 | One translucent face at +3 on a flat floor tiled with decorations level at 0 whose edges reach +3 | Tie-break |

NPC surface overlays (the clickbox highlight and the debug clickbox overlay) lie on the model's own
faces. They draw with the model's depth bias and each face's own bias, as the NPC does, plus the
tie-break.

## Transparent effect sorting

- The transparent bucket draws commands marked `transparentOrder: 'first'` in submission order.
  The [lobby reflections](../../src/render/scene/lobby/lobbyBossModels.ts) reuse the figures'
  posed meshes and draw before the glass, with `depthPrepass` to hide the far side of each figure.
  The rest draw far to near by origin distance, with `depthPrepass` commands such as
  [the ghost actor](#the-ghost-actor) last so their depth writes don't hide other translucent effects.
- NPCs also use depth-enabled opaque/alpha passes: opaque faces write depth and translucent faces
  read it. Their posed translucent triangles sort back-to-front in quantized camera-depth buckets,
  without face-priority interleaving. Alpha animation updates pass membership and face mappings
  before sorting. A sort can be reused if the pose, camera and placement it read are unchanged.
  Compare placement at the sort itself: a scene can temporarily replace the model matrix
  between sorts. The player keeps its priority-sorted rendering policy.
- NPC type config may add `transparentDepthBiasOffset` in NDC relative to the whole-model
  `depthBias`; the resolved opaque/translucent command values survive animation, instance sync and
  death retention. Highlights still use only whole-model bias. Sol's healing totem alone opts in:
  its translucent platform glow shares planes with opaque platform faces, so strict reversed-Z
  `GREATER` can reject fragments at equal depth. Its offset is an empirical tolerance of eight D24
  window-depth steps, `8 * 2 / (2^24 - 1)` (about `9.54e-7` NDC), towards the camera. This uses the
  command bias while keeping scene depth reads, not cache face-bias data or an upstream
  generated offset. It is fixed, not device-depth-scaled, and applies to the totem's entire
  translucent command, including coplanar alpha-animated body details. Isolated production-path
  captures checked idle/attack poses, multiple pitches/distances, arena placement and foreground
  occluders on RTX 3090/D24/MSAA. One pixel still differed from a selected-face depth-disabled
  diagnostic reference; exact raster parity and other GPU/device behavior remain unverified.
- Flight instances merge the `spotAnimRenderPolicy` default (`cullFace: 'back'`,
  `requireTransparentSort: true`) beneath caller styles, for player and encounter cue projectiles alike,
  independent of graphic id. Cached spotanim models (baked and skeletal, opaque and transparent)
  default to back-face culling, matching the player, NPC, LOC and projectile policy.
  Transparent faces also back-cull in the CPU sorter; without a camera projection the unsorted
  geometry retains GPU back-face culling. Explicit style overrides take precedence over part
  overrides; `none`/`front` apply to both passes and bypass the fast path's back-face shortcut.
  Intentionally two-sided custom geometry can explicitly use `none`; procedural lobby ribbons,
  ground telegraphs and overlays keep their separate policies.
- Backfaces can mask bright front surfaces, as on Colosseum's continuous crystal rays (2689–2692).
  The shared culling default handles this with no per-graphic branch and no brightness gain, bloom,
  lighting, alpha, depth or playback adjustment; encounter-owned floor depth bias is unaffected.
- `spotAnimMeshParts` builds sorting metadata only from emitted transparent triangles (lighting
  sentinel faces converted to black), so opaque or hidden vertices cannot reject a transparent part
  at the near plane. Metadata belongs to the loaded part, so replay instance clears cannot discard it.
  Skeletal poses own fresh geometry and metadata rather than aliasing the next pose's mutable model.
- Before sorting, `SpotAnimRenderer` transforms scratch vertices with the command's real model
  matrix (pitch, continuous yaw, scale), converts back to OSRS units (`worldZ = -osrsHeight / 128`),
  supplies translation separately and uses sorter orientation zero. Depth-enabled effects use the
  sorter's depth-only branch: mixing painter-style priorities for transparent faces with depth
  writes for opaque faces flips foreground layers when animation changes a face's opacity.
- Each active effect owns reusable permutation capacity, kept across same-id, same-graphic upserts.
  Separate instances never share writable sorted output; sorted commands use a distinct GPU-cache
  identity; a missing camera projection keeps unsorted geometry rather than hiding the effect.
- `PicoGLRenderer` sorts the transparent bucket back-to-front by squared camera-to-model-origin
  distance (ties keep input order); each model's internally sorted range stays intact. Object-level
  sorting is approximate for intersecting translucent meshes and implies no contact rule (e.g. the
  Zuk shield).

Corroboration: official RuneLite (BSD-2-Clause) at `ced4c4aba7a3cb7cace42e1f0c25a5f79b7faef2`.
Cite RuneLite by its own commit, never by a simulator commit.
[`GpuPlugin.java:1297-1319`](https://github.com/runelite/runelite/blob/ced4c4aba7a3cb7cace42e1f0c25a5f79b7faef2/runelite-client/src/main/java/net/runelite/client/plugins/gpu/GpuPlugin.java#L1297-L1319)
uses priority interleaving only for `RENDERMODE_SORTED_NO_DEPTH`;
[`ModelUploader.java:262-274`](https://github.com/runelite/runelite/blob/ced4c4aba7a3cb7cace42e1f0c25a5f79b7faef2/runelite-client/src/main/java/net/runelite/client/plugins/gpu/ModelUploader.java#L262-L274)
separates opaque and alpha output even in the depth-sorted path;
[`Zone.java:496-581`](https://github.com/runelite/runelite/blob/ced4c4aba7a3cb7cace42e1f0c25a5f79b7faef2/runelite-client/src/main/java/net/runelite/client/plugins/gpu/Zone.java#L496-L581)
orders alpha model origins within zones and keeps sorted model ranges. These are behavioral
references for independent code, not a port or proof of the client's projectile render mode.

## Effects drawn over the player

The player draws in `PicoGLRenderer`'s sorted pass: its color depth-tested against the opaque scene
without writing depth, then its depth alone. A graphic riding the player is a separate, depth-tested
draw, so one small enough to sit inside the body is hidden by it. Deep Burn's flame (`1351`, height
110) is a quarter-scale model at chest height that the body encloses (the real-cache case in
`OlmSceneCompositor.test.ts`); its cache model's render priority is 11, the player's 10.

- A graphic whose style sets `drawOverActor` emits every part with `Mesh3DCommand.drawOverActor`.
  The renderer draws those commands, wherever they are queued, between the player's color and its
  depth: opaque parts first, writing depth, then translucent parts blended as in the transparent
  pass. The rest of the scene still hides them; the player never does.
- The player's depth-only draw then writes the player's depth only where the player is nearer than
  what is there, which affects later draws alone.
- NPCs draw in the opaque and transparent passes, so their depth is already written: the flag does
  not lift an effect over an NPC.
- It is an explicit opt-in, today only `OlmSceneCompositor` for an `attached` Deep Burn cue. Deriving
  it from the model's render priority exceeding its wearer's is the general follow-up. It needs an
  audit of every player-attached graphic first, because it would change effects that show today.

## Background suspension clock

`useSimulationWiring` suspends `animationFrames` when the document is hidden, and on visible blur
only when that setting is on; native frame requests are canceled and callbacks parked. Its
`BackgroundClock` excludes exactly those intervals (including an unfinished one). Live tick anchors,
input-arrival deadlines, prayer-flick timestamps, both viewport interpolation clocks and NPC/minimap
animation deltas use that active time, so suspension does not restart the live tick: at 1x, pausing
450 ms into a tick leaves 150 ms after resume, and a 400 ms input with 300 ms lag still belongs to
tick 2.

RAF timestamps and replay-recording arguments stay raw browser times. `ReplayRecorder` (given the
shared clock by `useReplay`) normalizes epoch-style DOM timestamps, then converts frame anchors and
ancillary events to active time, keeping pause history for delayed/coalesced native events. A
standalone recorder's clock is unsuspended. Resume resets FPS scheduling, not interpolation phase.
This is not a wall-time replacement for audio, CSS animations or media.

## GPU-resident scene geometry

Merged static LOCs and terrain are immutable for a scene's lifetime, so their draw commands
(`ResidentMesh3DCommand`) carry an `ImmutableMeshSource` and a part index instead of vertex arrays.
The scene owner (`LocRenderer`, `SceneCompositor`) owns the source's recipe and lifetime; the
renderer owns its GPU residency. `materialize()` first hands over the build made while loading and
drops it, so after the first upload no CPU copy stays reachable. Later calls rebuild the arrays from
the recipe (cache loaders, the map's placements and terrain context, settings captured at build
time), byte for byte, without reloading animated LOC frames.

`PicoGLRenderer` tracks each source by id, resident or pending (queued to upload ahead, or waiting
to retry); a different source under the same id supersedes the old one in either state. Resident
sources are exempt from the stale-frame eviction of embedded meshes. Between frames, a byte budget
releases the least recently drawn sources not drawn that frame; a scene release releases the
scene-scoped ones, and dispose and context loss release all. A released source is rebuilt on its
next draw, once for all its parts. Animated and per-frame geometry keeps embedding its arrays.

Animated scenery advances even when it is off screen. In a 3D view, `LocRenderer` can omit a
placement only if its bounds across **all** frames lie beyond one side of the camera's view.
Placements that share geometry use the same bounds but their own model matrices. Missing or
nonfinite bounds keep the draw. Like the effect test, this ignores the near and far planes.

Baked opaque spotanim frames are resident too: one loader-scoped source per effect, owned by the
loader that baked it, so scene releases alone keep it. `SpotAnimRenderer` tracks the renderers
holding each shared bake through weak references. Disposing a renderer releases its holds;
collecting an undisposed renderer also makes its holds inactive. An unheld bake remains reusable
until the next new bake from that loader sweeps it and retires its source. The renderer then frees
the retired upload between frames. This releases unused effects from departed encounters without
retiring effects another live renderer still holds. Once spotanims load, the viewport queues them with
`prepareResidentSources`, which uploads load-time bakes ahead of first use, a bounded amount per
frame, and never rebuilds. A source retires when its loader clears its caches: it never uploads or
rebuilds again, and `SpotAnimRenderer` replaces the stale entry with a fresh bake before its next
read or draw. When the viewport's spotanim loader is replaced, `retireResidentSources(loader)`
releases that loader's sources.

Consecutive compatible parts of one immutable source can share a VAO and its buffers. A baked
animation still draws only the requested frame: its part selects a range, not the whole upload.
Indexed draws start at a byte offset into the index buffer; unindexed draws start at a vertex.
The renderer counts and releases the shared storage once, when it releases the source.

A resident upload is published only if every nonempty part is ready and GL reports no error at
the end of the upload (error flags raised before it are cleared first). A failed build or upload
deletes what it created, keeps any arrays already handed over, and retries with growing waits; a
persistent failure is logged once as an error, which is what reports it. A context restore resets
pending retries.

Animated embedded meshes keep their VAO when the vertex count changes. Their buffers are rewritten
in place and only grow; draw counts follow the new arrays, so storage past them is never drawn. A
resize uploads everything a rebuild would. Layout changes (an attribute appearing or disappearing,
the program's need for normals, the index type) still rebuild the VAO. Grown storage is released
with the VAO.

Keep commands and their vertex arrays unchanged while `renderCommands` runs. Within that call,
if the same VAO draws the same array again without a resize or an intervening rewrite from another
array, the renderer can skip comparing its bytes. A figure and its reflection share a pose this
way. Between calls, animation can edit arrays in place, so the first rewrite checks the bytes again.

### Texture layers and untextured draws

The uploaded geometry determines whether a draw needs a texture layer. With a texture-ID
array, the vertex shader passes the layer to the fragment shader with `flat` interpolation.
Keep that path even if textures haven't loaded yet or only some faces use them. Without the
array the layer is always zero, including on the untextured instance atlas. The renderer can
use a program with no texture-layer varying for those draws, including the player's depth
pass. It still applies vertex color, alpha and depth bias.

Disabling the attribute alone doesn't have the same effect. A backend can rewrite triangle
indices to supply the correct vertex's `flat` value based on the linked shader, even for a
constant attribute. [ANGLE's Metal implementation](https://github.com/google/angle/commit/adaa3da39715972f740be97c7fbd70d0e35e4b5d)
is one example. The choice of program doesn't change the order of geometry or split draws.

## Known limitation: format-3 face depth offsets

Format-3 models (`ModelData.decodeV3`, the trailer read per RuneLite `ModelLoader.decodeType3`)
can end with a per-face depth offset block (`faceZOffsets`). The decoder does not read it, so these
models reach the face-bias path (`faceBias`, used by the LOC mesh loader) without it, and their
overlapping faces render with no per-face offset. Reading it would change the draws of the affected
models, so it is a rendering change of its own: wire it into `faceBias`,
regenerate the render goldens, and check the affected models in the 3D scene, which the tests
cannot confirm.
