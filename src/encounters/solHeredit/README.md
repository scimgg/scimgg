# Sol Heredit

The final wave of the Fortis Colosseum, registered as `sol_heredit` and routed at `/colosseum`. The former
`/sol-heredit` link opens a direct Sol start (wave 12); see
[Legacy slugs](../../../docs/architecture/encounters.md#legacy-slugs).

**Status: playable; several mechanics are fitted or unverified.** The manifest in [`src/encounters/modules.ts`](../modules.ts) sets
`isWorkInProgress: true`. Many rules are fitted models or simulator policy rather than recovered game
rules, and the in-world presentation has only been checked by the automated simulation and renderer
tests. The practice setup defaults to Blasphemy III.

## Evidence

- [Facts spec](../../../docs/encounters/sol-heredit-facts-spec.md): the
  [capture inventory](../../../docs/encounters/sol-heredit-facts-spec.md#captures) (aliases K, M, N,
  L, A, B and C) and the
  [timing verification ledger](../../../docs/encounters/sol-heredit-facts-spec.md#timing-verification-ledger),
  with each rule's value, sample count and status.
- [Capture analysis](../../../docs/encounters/sol-heredit-capture-analysis.md): the derivations
  behind the tile sets, beam timing, pursuit and special selection.
- [Unverified behavior register](../../../docs/encounters/sol-heredit-unverified.md): every model,
  policy and known omission, with the recording that would verify it.

The tests read facts extracted into `__tests__/fixtures/`, not the captures themselves. The
ground-attack and pursuit tests (`captureConformance.test.ts`, `pursuit.test.ts`) use extracts from
K, M and N. The beam tests (`beamTimeline.test.ts`) use K, M, N, L and A. They take the recorded
inputs (Sol's attack ticks, crystal spawn tiles, NPC order and fitted ready-delay rolls) as given and
omit the known death-tick charge. Passing replay tests therefore do not show that the autonomous timing
is correct.

## Practice controls

These are practice aids, not modeled game behavior.

- **Sol Attacks** off stops his own attacks. Switching it off mid-fight cancels any attack in
  flight: a telegraph, triple or grapple already shown finishes visually but deals no damage.
- **Attack Style** (a setup choice) pins regular attacks to spear or shield, read at each launch.
  The seeded style roll is still drawn and variant alternation is unchanged. The pin also overrides
  the forced spear that opens the fight and follows each transition.
- **Light Beams** off cancels the current beam round and stops new crystals spawning. With Sol Attacks
  off and Light Beams on, ready beams warn without an attack telegraph.
- **Molten Sand** off hides the sand rather than skipping it. Strikes still roll and form, so the
  seeded stream is unchanged, but no bolt is shown, nothing burns and the snapshot lists no pools.
  Switched back on, every pool formed meanwhile shows and burns.
- **Attack Telegraphs** outlines where his next attack will land.
- **Trigger grapple** and **Trigger triple attack** queue a special for his next ready, in-reach
  attack slot. It launches through the same path as a rolled special, so it never overlaps an attack
  in flight. It launches at any HP, even with Sol Attacks off. With Sol Attacks on, a pending forced
  spear still goes first. Repeating a command replaces the queued special.
- **Add beam crystal**, **Strike molten sand** and **Clear molten sand** act immediately.
- **Boss HP presets** (Start, 90%, 75%, 50%, 10%) set his HP. Setting it into enrage starts the
  sand drip with the same first-single delay roll as a natural enrage. Leaving enrage stops it, and
  re-entering re-arms it. A preset also clears Totemic's totem and re-arms its half-HP trigger.

## Code map

| Owner | Holds |
| --- | --- |
| `constants.ts` | arena, transition schedule, sand and beam-round timing, Sol's modifier constants |
| `phases.ts` | the five HP transitions and enrage, taunt text |
| `moltenSand.ts` | sunfire strikes and the pools they leave |
| `beams.ts` | beam rounds: readiness, warning, charge, fire and hit |
| `modifierEffects.ts` | Sol's composition of the shared modifiers: Bees, Quartet, Totemic, Solarflare and Volatility scheduling and cleanup |
| `modifiers.ts` | the offered modifiers and setup notes |
| `controls.ts`, `commands.ts` | practice toggles, HP presets and commands |
| `arenaBoundary.ts` | the arena-fence LOCs, which also feed collision |
| `SolHereditEncounter.ts` | wires the above to the `Encounter` contract; owns wave 12's arrival after wave 11 from C−5 to Sol's add and landing cue at C (`SOL_ARRIVAL`) |
| `arrivalCutscene.ts` | that arrival's presentation as pure functions of C: the fade, the forced camera angle and shake (`solArrivalFrame`), and when the seated Sol and the empty throne show |
| `SolHereditSceneObjectController.ts`, `renderConfig.ts` | pool, fence and throne LOCs; NPC clips (the seated Sol's included) and render settings |
| [`src/npcs/colosseum/`](../../npcs/colosseum/) | Sol (`sol.ts`), his attack scheduler and special selection (`attackScheduler.ts`), tile sets and aim (`solAttacks.ts`), grapple, beam crystals, the Fremennik warband, and their constants |
| [`../colosseum/modifiers/`](../colosseum/modifiers/) | the shared Colosseum modifiers: rules (Doom, Blasphemy, Frailty, Myopia), Bees, Totemic, Solarflare and its route runner, Volatility |
| `src/core` | shared behavior: `pursuePlayer` routing, `npcStickyPursuit.ts` (warband), `combat/npcRegeneration.ts` |
| `src/audio/solHereditAudioRules.ts` | sand, beam warning and beam impact sounds |
| `src/render/scene/ColosseumSceneCompositor.ts` | Sol-specific graphic styles, batching and tile overlays, the render-only seated Sol and the arrival's cutscene frame; shared cue playback is in `EncounterCuePlayer` |

Telegraph geometry, asset identities and sampled timings are capture-backed. Per-tile variants, pool
rotations and sub-tick presentation are modeled; the register's
[presentation rows](../../../docs/encounters/sol-heredit-unverified.md#presentation--chat) list them.
Sol's eager-prayer failure emits a chat message; the Solarflare prayer drop does not.

The modifier icons (`public/assets/encounters/modifier-*.png`) are not committed: `npm run setup`
draws each from one cache sprite, as listed in
[`scripts/assets/sprite-manifest.json`](../../../scripts/assets/sprite-manifest.json). The warbander
and totem clip sounds are rendered from cache sound data by the
[runtime synth](../../../docs/architecture/audio-synth.md). Sol's arena entrance plays only after wave 11
([facts §1.4](../../../docs/encounters/fortis-colosseum-facts-spec.md#14-hand-off-to-wave-12)): the
seated Sol (12827, render-only, on his throne through the waves) jumps (`10876`) at wave 12's start,
the screen fades out and the camera turns north, and Sol lands (`10877` with spotanim 2666) at C as it
fades back in, the camera shaking for three ticks. A direct start opens with him already in the arena.

A spawn clip whose sequence defers walking holds the NPC's drawn movement until it ends, and the NPC
then catches up along its route (`heldNpcPosition` in `src/render/npc/npcRenderPosition.ts`). Only the
minotaur's 10845 outlasts its first step, so only it lags its server tile
([facts §6.5](../../../docs/encounters/fortis-colosseum-facts-spec.md#65-minotaur-12812)); it is
render-only, and the clickbox and overlays follow the drawn model.

## Not simulated

Varied crystal spawn tiles (each edge has one fixed spawn, including the first crystal's), the
grapple's item strip on failure, and modifier audio. The modifiers' molten pools (Volatility III,
Reentry) are run state in `colosseum/modifiers/moltenPools.ts`, carried from the waves into his fight.

## Fortis Colosseum waves 1–11

A run can start on any wave (the **Start Wave** setup choice; 12 is a direct Sol start). The waves
and their intermissions are owned by [`../colosseum/waves/`](../colosseum/waves/) up to wave 12's
start, which fixes Sol's control tick C; the encounter owns the arrival from there, and
`SolWaveDirector.ts` runs Sol's stage from C. A wave start's practice setup (the
start wave's spawn layout and start tile, `colosseumSpawnLayout` and `colosseumStartTile`) is
modeled in `../colosseum/waves/spawnLayout.ts` and resolved in `controls.ts`; like the start wave,
both are `runStartMechanicsKeys`, so a recording keeps them. The run publishes them back as the
snapshot's `runSetup` (what it started with, and what the wave being fought spawned on), which
Practice compares the saved setup against and the top chrome's Edit layout tool
(`../colosseum/ColosseumLayoutTool.tsx`) copies; that tool's Start is the `go-to-wave` practice
restart (`planPracticeRestart`). The session's Retry (Ctrl+R; `colosseumSession` in
`../colosseum/runChrome.ts`) is the `retry-wave` one: the current wave's modifier choice again where
the player stands, owning the set owned before it, carried as the `colosseumRetry` run override (also a
run-start key). A Retry of wave 12 is a wave run started on 12's choice that hands off to Sol as usual. One pure
planner, `planColosseumOpening` in `controls.ts`, reads what a setup opens on (Sol's own stage or a
choice, the wave, the configured and owned sets, the opening tile and facing), so the encounter's
opening, its start position and facing, the fight-start countdown and the restarts agree. The
configured set's source is the encounter's (`modifiersFollowSetup`, recorded with the run): the
player's own set, or the start wave's default, resolved again at every opening. Restart fight keeps
the tile too (`planRestartStart`). Their evidence and rules:

- [Facts spec](../../../docs/encounters/fortis-colosseum-facts-spec.md): wave structure, spawns,
  NPCs and modifiers as captured, with sample counts and status.
- [Policy](../../../docs/encounters/fortis-colosseum-policy.md): what the simulator does where the
  evidence leaves a choice.
- [Open questions](../../../docs/encounters/fortis-colosseum-open-questions.md): what is still
  unresolved, and the recording that would settle it.
