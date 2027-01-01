# Training framework

Training teaches one skill at a time inside the real fight. A **lesson** is what a learner picks in
the Lessons chooser ("Training" is the code's name for the feature; the learner sees Lessons). In
code a lesson is a **Tech**: one validated object, made by `tech()`, that pins a moment of a fight,
gives one correct way to play it (the example) and says what counts as playing it right (the goal).
A contributor writes that object once, and the framework derives every way of teaching it:

| Mode | What happens | Counted as progress |
|---|---|---|
| **Watch** | The example is played on the learner's own character, with a visible mouse pointer. It opens held on its first frame and plays only when the learner presses Play; the learner can pause, step, scrub and replay. | Never |
| **Guided** | The learner plays. The fight stops on each decision until the learner answers it with the real control. | Never |
| **Drill** | The learner plays at full speed, and each attempt or cycle is judged. | When played without the ghost or Drill step markers |

**Review**, opened from a Drill miss, replays the learner's own frames of that miss. All four run on
the simulator's ordinary engine and encounter code through one session object, so what a learner
practices is the fight the app plays.

- Why training is shaped this way: [Training guidelines](../design/training-guidelines.md).
- How to add or change a lesson, step by step:
  [the training Tech guide](../../.agents/skills/training-tech/SKILL.md).
- This document: how the framework works, and where each behavior lives in the code.

## What training is, and what it is not

- **It is the real fight.** A session drives the mounted engine through one interface
  (`TrainingHost`). There is no second simulation and no engine snapshot: every attempt, and every
  retry, applies the Tech's situation again from tick zero.
- **It is one description with many presentations.** The example says what to show. The goal says
  what counts. They are judged independently: a learner who solves the situation another way than
  the example has not missed.
- **Nothing is a gate.** There is no mastery, streak, prerequisite or required order of modes. Any
  lesson and any mode can be entered at any time, and a path says what builds on what without
  locking anything ([What training is for](../design/training-guidelines.md#what-training-is-for)).
- **It is not a tour or a replay.** The spotlight tours of the app live in `src/tutorial/` and are
  a separate system; starting training ends a tour or Tutorial Mode, and the reverse. A training
  run produces no take-over recording ([What is stored](#what-is-stored-and-when-results-reset)).
- **A Tech is code, not data.** Its signals, checks and guidance are TypeScript functions over the
  encounter's own facts, and its demonstration is always its scripted example: a Tech cannot supply
  a player of its own.

### Vocabulary

| Term | Meaning |
|---|---|
| **Lesson** | What the learner chooses and sees. One lesson is one Tech. |
| **Tech** | The object in code (`Tech` in `model.ts`), made and validated by `tech()`. |
| **Binding** | One encounter's file of typed helpers that Techs are built from: its situations, signals, goals, guidance and tips. The only training code that imports an encounter. |
| **Situation** | The exact tick-zero setup (the **baseline**), an optional prefix of inputs, and the tick teaching begins on. |
| **Section** | A named part of a Tech with a start signal, an example and a goal. It plays once, a counted number of times, or until a signal. |
| **Cycle** | One play of a section, from the sample its start signal was seen on. |
| **Take** | Ordered player inputs for each section, relative to the cycle's start. The Tech's own take is its **example**. |
| **Decision** | An example input marked with a prompt. Its **tell** is the committed sample that shows it, one tick before the input must land. Unmarked inputs are supporting. |
| **Goal** | What counts in one cycle: outcomes to earn, hazards to avoid, and optional method checkpoints. |
| **Performance** | What the engine produces from a take: per-tick frames of the player, the inputs as timed intents, and the decisions. |
| **World** | One variation of a lesson: an alternative the fight itself would deal. |

### Layout and dependency direction

```
src/training/                                   generic framework
src/training/content/<encounter>/binding.ts     that encounter's binding
src/training/content/<encounter>/*.tech.ts      one Tech per file, default export
src/training/content/<encounter>/*.controls.ts  that Tech's named controls (tests only)
```

The app seam, the presenters and the tests are in the [file map](#file-map).

- The generic framework never imports `src/encounters/` and names no encounter. Encounters never
  import `src/training/`. Only `content/<encounter>/` imports an encounter.
  `__tests__/dependencies.test.ts` checks all three.
- Techs are discovered by one glob over `content/**/*.tech.ts` (`TECHS` in `catalog.ts`). Adding a
  lesson is adding its files: there is no registry and no test that lists lessons
  ([Keeping lessons cheap to add](../design/training-guidelines.md#keeping-lessons-cheap-to-add)).
- `src/render/` never imports training: the app adapts training's output to render-owned inputs.
- `session.ts` does not import the catalog: whoever starts a lesson hands the session what it needs.

## A lesson at a glance

[`shadow-waves.tech.ts`](../../src/training/content/yama/shadow-waves.tech.ts) is the shortest
complete shipped lesson. Read it beside this table; each row names the part of this document that
explains the field.

| In the file | What it is | Explained in |
|---|---|---|
| `id`, `title`, `goalVersion` | Identity, the learner's name for it, and the version stored progress is kept under | [What is stored](#what-is-stored-and-when-results-reset) |
| `purpose`, `topic`, `about` | Where the chooser lists it and its goal: what the exercise is | [Purpose, topics, paths and practice offers](#purpose-topics-paths-and-practice-offers) |
| `evidence` | Repository paths of the committed facts the lesson relies on | [Certification](#certification) |
| `situation: phase3.situation({...})` | The pinned fight: loadout, mechanics, seeds, start tile and `throughTick` | [Situation and baseline](#situation-and-baseline) |
| `markers` | Static tiles drawn while Marked tiles is on: places with optional labels and cues, or a tile pack | [Presenters](#presenters) |
| `count` (not in this lesson) | The count a method is taught on, shown by the player's Tick Counter | [Presenters](#presenters) |
| `sections[0].start`, `until` | The signal a cycle starts on (`phase3.wavesNear`), and the signal that ends the section, with a bound | [Sections, anchors and entry](#sections-anchors-and-entry) |
| `sections[0].example` | The take: steps into each wave, with decisions marked | [The example take and decisions](#the-example-take-and-decisions) |
| `sections[0].goal` | One outcome: every wave of the group passed without a hit | [Goal and evidence](#goal-and-evidence) |
| `guidance: phase3.guidance(...)` | What Guided accepts from wherever the learner stands | [Guidance](#guidance) |
| `tips` | A certified rule of thumb, shown with a hold and with a miss | [Tips](#tips) |
| `variations` | Two worlds: one wave, or two close together, each with its own `teaching.ending` | [Variations](#variations) |
| `teaching` | What is said around the example: the `focus`, and an `opening` and an `ending` where they help | [Teaching](#teaching-search-words-and-the-course-menu) |

Beside it are [`shadow-waves.controls.ts`](../../src/training/content/yama/shadow-waves.controls.ts),
the takes that must fail or pass, and
[`displaced/yama-shadow-waves.test.ts`](../../src/training/__tests__/displaced/yama-shadow-waves.test.ts),
which plays it as a learner who stands somewhere else. No registry lists the lesson: the catalog
finds the file.

## The model

Every type is in [`src/training/model.ts`](../../src/training/model.ts), with a comment on each
field. This section says what each concept is for and which code owns it.

### Time convention

One rule, used in files, tests, error messages and tools:

- A committed sample `T` (`Sample`) holds the state and ordered events **after** advancing tick `T`.
- An input marked `beforeTick: T + 1` is applied, in authored order, **before** advancing `T + 1`.
- A signal observed in sample `T` cannot change tick `T`.

Section-relative inputs use `beforeOffset(n, ...)`: before advancing the `n`th tick after the
cycle's start sample. Offsets start at 1, because the start sample is already committed when its
signal is seen. A decision at offset `n` has its tell on the sample at offset `n - 1`.

A sample's state carries both `playerPreviousPosition` and `playerPosition`, because some mechanics
read the player before the tick's movement: an impact on tick `I` reads the tile that sample
`I - 1` shows.

Beside the state, a sample carries what the engine knows of the player's clicks and nothing
else holds: `walkHeld`, `walkTarget` (the ground click still in force, kept by whoever advances
the engine), `pendingLocInteraction` (the object clicked and not yet used, by key),
`usableLocInteractions` (the objects a click would use now) and `pendingItemPickup` (the pile a
Take was clicked on and not yet picked up, by `GroundItem.id`; the engine drops it when the pile
goes or another click replaces it). The driver and the app build it the same way (`sampleOf` in
`driver.ts`).

### Situation and baseline

**What.** A `Situation` is the encounter kind, the encounter's constructor `options`, a `Baseline`,
a `prefix` of inputs by absolute tick, and `throughTick`, the last tick of the quiet seek. The
baseline pins everything a take relies on: mechanics options, the encounter's whole seed payload,
the combat seed, stats, inventory, equipment, supplies, attack styles, prepot, the start tile,
opening commands and, optionally, the boss's starting HP.

**Why.** A lesson must play the same on every attempt, in the pre-roll and in certification, so one
routine sets it up everywhere, and a retry is that routine again.

**Where.** `TrainingDriver.applySituation` in `driver.ts`. It refuses an engine of another
encounter kind or built with other constructor options, resets the run from a configuration in
which every input is the baseline's, reapplies the loadout (an engine reset alone keeps the
outgoing inventory and supplies and opens with nothing equipped), and queues the opening commands.
It then checks tick zero: the combat seed, and the encounter's whole effective seed payload against
the baseline's, so a seed the baseline left out is caught. Last it advances to `throughTick`,
applying the prefix, and returns a `SeekBoundary`: the last sample and any ground click still being
walked. The driver publishes nothing while it runs. Completion ownership is a fixed policy
(`TRAINING_COMPLETION_OWNERSHIP`), so a defeat in training starts no victory sequence.

### Sections, anchors and entry

**What.** A Tech is an optional `entry` and a flat list of `Section`s. A section's `start` is an
`Opportunity`: a `Signal` the binding declares, matched against one committed sample, with a bound
on how long the section waits for it. The sample that matches is the cycle's anchor: every offset
and checkpoint window in the cycle counts from it. A section plays once by default, `count` times,
or `until` a signal with a tick bound and an explicit result for running out. One decision sequence
is one section played once; a rhythm is one repeated section; an opening and a loop are two.

**Why.** Anchoring on what the fight does, not on a tick number, keeps the example and the judge in
step with a learner who is early or late.

**Rules the judge applies** (`TechJudge` in `judge.ts`):

- The next occurrence of a section's start settles the open cycle before a new one opens, even
  after the last counted cycle, so no cycle is judged on the next one's evidence.
- Each deadline has one owner (a start's `within`, an `until`'s, the entry's) and expires on its
  last eligible sample.
- A start `atTakeover` is asked of the attempt's first sample alone, and never settles the cycle it
  opened. It is for a lesson that opens as the learner takes over, on a tick of its own in each world
  (`olm-melee-recover`).
- **Practice is open-ended** when the last section repeats a counted cycle (`practicesOpenEnded`:
  `count` above 1 and no `until`). In live play the judge then keeps opening and judging cycles
  past `count` for as long as starts keep coming, through failed cycles too, and each closed cycle
  is one judged unit. For any other Tech the unit is the whole attempt. The demonstration, the
  pre-roll and certification always play the authored count (`JudgeMode`).
- A last section with no `until` may name the encounter fact that ends its practice (`endsWhen`, for
  example the boss defeated). The sample that carries it is judged first; an open undecided cycle then
  closes as interrupted, with no verdict and no count, and so does a one-shot attempt
  (`JudgeResult.interrupted`). In a bounded attempt the fact ends the attempt as
  the fight's end does.
- The last section's `until` and `endsWhen` may carry a one-line `ending` ([Endings](#endings)).

A cycle of a section with a learner-facing `name` is called by that name, with its number when the
section repeats (`cycleName` in `sessionView.ts`).

**Entry.** An `Entry` describes a rhythm the learner must find before the sections start: a
candidate cycle starts on `acquire` and is locked once the `corroborate` checkpoint is met, within
`withinCycles` candidates and `withinTicks` ticks. The judge reports `EntryState`, and in
open-ended practice a failed cycle returns the learner to finding the rhythm. No shipped lesson
uses an entry ([Known limits](#known-limits)).

#### Where each kind of text goes

A section carries no explanation of its own. Each kind of text has one place, and answers one question:

| Text | Where | Answers |
|---|---|---|
| A topic's `payoff` and `intro` | Over the method's steps | What the method or mechanic is, why and when to use it |
| `teaching` | The selected lesson, and Watch's cue | What the example starts from, and what to notice |
| `about` | The selected lesson, as its goal | What this lesson asks for, and so what it judges |
| The example's lines (`say`), the step markers, the pointer, the `count` | Over and around the player in Watch, and the held step's marker in Guided too; the count in the player's Tick Counter, in every mode | How it is done |
| A decision's prompt | Guided's hold | What to do now |
| A tip | With Guided's hold, and with a miss of its check | The rule to remember, and how to fix the miss |
| A miss's reason | As it happens, and in Results | What went wrong |

Guided does not show the example's lines. Something a learner must know even if they skip Watch goes
in a prompt or a tip as well (the Bandos lessons' tip on Protect from Missiles).

### The example take and decisions

**What.** A `Take` is the ordered inputs for each section, relative to the cycle's start. An input
is a ground click or one of the player's own actions (`TAKE_ACTION_TYPES`, a click on a scenery
object among them); debug, reset and
encounter commands are not takeable, since a take must be something the player could do. An input
wrapped in `decision(prompt, ...)` is a decision. A repeated section has one example, played in
every cycle of it.

**Why.** The example is the only demonstration a contributor writes. Watch, the ghost, the pointer,
Guided's holds and certification are all derived from it, so they cannot disagree.

**Where.**

- **Playing a take.** A `Performer` is a function from the committed sample and the cycle position
  to the inputs for the next advance. A Tech's demonstration is always
  `scriptedPerformer(exampleTake(tech))`. `runAttempt` in `driver.ts` plays any performer against
  the judge to a bounded end; tests and tip certification use it to play other takes.
- **The pre-roll.** `performTake` in `performance.ts` plays the take quietly on the learner's own
  engine, captures one `ActorFrame` per tick, then applies the situation again, also when the play
  throws. `PerformanceCache` keeps one performance per frozen Tech and key, and refuses an example
  that fails its own goal, so a broken example never reaches a learner. Event ids are not rewound
  by a pre-roll: compare events by payload and order.
- **NPCs a cycle produces.** An NPC with a fresh id each cycle is clicked by what the cycle
  produced (`clickSpawned`, `SpawnedTarget`), by a `SpawnKind` the binding declares. Each consumer
  resolves it against its own run (`resolveInput`). Where the learner's cycle has not produced it,
  Guided says so and does not hold.
- **Scenery objects.** A click on an object the encounter declares (`clickObject(key)`, the
  `locInteraction` action) is its own input, not a ground click: the engine walks the player to
  the object and uses it on arrival, and a ground click to the same tile uses nothing. Each
  consumer applies it as the viewport's object click does (`applyPlayerInput`, `src/core/playerInput.ts`), and refuses it
  before anything reaches the engine when the encounter does not declare or accept it. It never
  carries Ctrl.
- **Clickable on the tell.** A scripted click bypasses the game's click picker, so certification
  requires every decision's target to be clickable on its tell sample (`unclickableTarget`): an
  NPC by the engine's targetable rule, an object by `Sample.usableLocInteractions`, a Take's pile
  by being in `state.groundItems` (`off-ground` otherwise). In the learner's own fight Guided
  declines a hold whose target cannot be clicked, and says so.
- **A Take in Guided.** The hold resolves the pile on its tell (`BeatInput.pile`). A ground click
  onto it is refused with "You clicked the ground, not the <item>." (the item named from the
  inventory catalog, else "the item"), since only the Take keeps the player going to the pile; a
  Take of another pile is refused as a different item.
- **The example beside the learner.** The session exposes a read-only `ExampleTrack` (`track.ts`)
  outside the tick-rate view, for consumers that sample every animation frame. Its alignment
  starts at the seek boundary and re-anchors at each cycle start onto the example's same cycle. A
  binding may declare when the example stops matching the learner's world (`Comparability`); the
  track is then not comparable, with a one-line reason, and nothing of it is drawn until a cycle
  start the binding accepts. A binding may instead match per sample (`Comparability.matchAt`):
  asked on every live Drill and Guided sample, hidden or not, it answers `aligned`, `at` (a named
  moment of an example cycle, resolved on the example's own cycle starts), `hidden` or `reference`
  (drawn, but not coached from: see the ghost presenter below), for that
  sample alone, so the ghost returns on the first sample the fight is back in a state the example
  shows. Under it the alignment carries `through`, the frame before the example's next cycle, so
  neither the ghost nor its footprints run on into a part of the example the learner has not
  reached; a moment with no frame hides the ghost with `NO_EXAMPLE_MOMENT`. An unchanged effective
  alignment keeps the track's identity. Each Review frame keeps the alignment and reason it was
  shown with live. Comparability never decides a Guided hold, a marker or the judge, and Watch
  never asks it.

Every Tech has `markers` (`LessonMarkers`), its static tiles, in one of two forms:

- `{ places, placeLabels?, cuePlaces? }`: the method's own tiles. `cuePlaces` are the ones a hazard is
  on at the moment to act. `placeLabels`, when present, names each place in the same order (one line
  each, one per place, `''` for a tile drawn without a label; `tech()` checks both). A lesson with no
  fixed tiles writes `{ places: [] }`.
- `{ pack }`: an encounter preset with its own positions, labels and colors, for a lesson that teaches
  that exact preset. Give the lesson its own copy (`structuredClone`): the session freezes what it
  publishes, and the presets are shared.

They are never timed hints. The set is passed on whole, as authored, from the lesson to its worlds, the
session's view and the presenter: no step copies it field by field.

### Goal and evidence

**What.** A `Goal` has outcomes to earn (`expect`), hazards to avoid (`avoid`), ordered method
checkpoints, a window (`within`) and the reason given when the window ends unmet.

- An **outcome** or **hazard** reads something the engine resolved: a hit's `prayedCorrectly`, a
  received hit, an encounter's own resolution fact.
- A **checkpoint** is a method fact (`CheckpointFact`: a tile, a move straight from one tile onto
  another, an active prayer, an attack started) inside an inclusive window of offsets. A move
  matches only on the sample the actor arrives, so waiting on the tile early is not the move.

**Why.** A lesson that teaches getting through a mechanic judges the result, so any move that
works passes; a lesson that teaches a named method judges its steps
([Coaching and judging](../design/training-guidelines.md#coaching-and-judging)). If a goal needs a
fact the encounter does not expose, the encounter adds a neutral resolution fact where it decides
it; training never re-implements hit geometry.

**Where.** `TechJudge.observe` in `judge.ts` runs once per committed tick and returns a
`JudgeUpdate`, so a live session learns of a miss when it happens. The judge sees only samples
after the seek.

**Reminders.** A check may be declared a `Reminder` with one line of advice. It is observed like
any check but never fails a cycle, holds Guided or opens Review. Its advice is said when its
condition begins and again only after the condition has stopped and begun again. A goal keeps at
least one required check (`tech()` refuses one that has none).

**Reports and measures.** Each decided cycle carries a `CycleReport`: every required hazard with
how often it fired and why, every outcome or checkpoint missed, each reminder with its count, and
whether the cycle was cut short. A goal may declare `measures`: named whole-number counts per
cycle, shown in the report and never judged.

#### Judging rules (reference)

- A cycle lasts its goal's `within` ticks and keeps the first verdict reached in it. It is still
  observed to the end of its window for its report.
- A failure beats a pass on the same tick.
- A goal with required hazards can pass only when its window ends. A goal without them passes as
  soon as its evidence is complete.
- Of several failures on one sample, the one reported is the first in the judge's order: hazards,
  then outcomes, then checkpoints.
- Checkpoints are met in order. One whose window closes unmet is a miss, and the order moves on.
- An event is consumed by at most one checkpoint. A state fact (a tile, a prayer) satisfies at most
  one checkpoint per sample.
- A cycle still undecided when an `until` signal, a stop or the fight's end closes it is
  interrupted, not missed.
- An attempt in which no cycle was judged is not a pass (`FailureKind` `nothing-judged`).

### Guidance

**What.** `Tech.guidance` is the binding's say on what a decision asks of this learner, judged on
the tell sample of the learner's own fight. Without it Guided holds for every marked input and
accepts exactly the example's input.

**Why.** A prompt must ask for what this learner's fight needs, not for what the example did
([Coaching and judging](../design/training-guidelines.md#coaching-and-judging)).

**Whether an input applies** (`Guidance.applies` returns a `BeatApplicability`):

| Answer | Meaning | Guided |
|---|---|---|
| `applies` or undefined | The learner has to make it | Holds for it |
| `satisfied` | Its purpose is already met as the learner stands | No hold; says the reason |
| `not-applicable` | It does not arise in the learner's fight | No hold; says the reason |
| `instead` | It arises, but the answer is another input | Holds for that input, under its prompt |
| `later` | Its moment has not come in the learner's fight | Asks again on each following tell of the cycle |

A Drill's prompt follows the same answers. Watch, the ghost and the pointer keep the example's own
input and tick.

**Ground clicks judged by what they accomplish** (`Guidance.groundClickAim` returns a
`GroundClickAim`). A dodge usually has more than one right tile, so a binding may give a marked
ground click an aim: the hold's `instruction` and `answeredBy(move)`, which accepts or refuses a
candidate click by where it takes the player. The framework projects the click the way the game
moves the player (`projectGroundClick` in `groundClick.ts`) and hands the binding the tile the
player is read on at each tick. The binding asks its encounter's own hazard rules and lists no
tiles. The contract is narrow on purpose: this click, left to take effect with no corrective
click, answers the mechanic visible on this tell. A click whose projection cannot be
known (`UnknownMove`: run energy could run out on the way) is taken, never guessed at: the fight
decides, and it is never the tile marked. On the tell, exactly one of three things happens:

- **Held and marked.** A plain click on some tile within `GROUND_CLICK_REACH` (or the aim's own
  `reach`) answers from where the learner stands. Guided holds, marks one such tile, and takes any click that answers.
- **Said.** Nothing within reach answers (`NOTHING_ANSWERS`), or only a click with Ctrl held does
  (`ONLY_WITH_CTRL`). Guided does not hold and says so in one line.
- **Quiet.** Making no input already answers: standing still, or carrying on along the walk under
  way (`projectNoInput`, from `Sample.walkTarget`). Guided neither holds nor says anything, except where
  a roll decides whether it does (`unsure`, below): then it says so.

A click can do what its step is for and still leave the learner late for the next one. The aim then
accepts it with `costs`: Guided takes the click and says that line once as a note, a Drill judges only
the later check, and such a tile is marked only when no better one answers. `GroundClickAim.runsInto` is the same for another
mechanic the click would meet (a shadow wave beyond a Shadow Crash): it steers the marker and says so,
and never asks anything of a learner whom staying put already answers for. A learner whom doing
nothing would leave late is asked for the better click where there is one.

Some decisions are answered by an input of another kind too. `Guidance.otherAnswer` judges it by the
same contract: where a 4:1 lap asks for a run up beside the hand, clicking the hand again keeps the
lance swinging, and is taken; the attack asked for may be clicked with Ctrl held where walking is
quick enough.

A method is judged the same way. The Olm method lessons' aims run `decideOlmHead` (`headTurning.ts`), the function the
encounter itself turns Olm's head by, and the engine's own attack range and walk into it
(`attackReach`), on where the click leaves the learner. Their goals check attacks, turns and what Olm
does, never a tile. A result that rests on a roll the learner
can't see yet is refused only where it fails whichever way the roll went. Where it may still go wrong, the
answer is `unsure` and its `costs` says so: such a tile is marked only when nothing surer answers.

General Graardor's door-altar and Shadow lessons play the click on ahead (`playAhead` in
`content/bandos/fightAhead.ts`), with the engine's own NPC step, reach, attack clock and flinch and the
player's own pathing. A run is right if he gets no attack in and the next attack leaves on time; Guided
adds when it puts the learner off the lap as taught. The Drill asks for the attacks on their ticks, the
run under him held by the altar, the door or the fish, the fish left on the floor and no attack from him.
The two lap lessons, judged for one lap, also ask that another could follow. Neither asks for a tile.
`bandosAnswers.test.ts` compares both with the fight, in both directions.

An aim is asked only for a beat whose one marked input is a ground click. Any other beat stays
exact.

**A ground click the example makes no input for** (`Guidance.unmarkedGroundClick`). One move of
the example can answer two mechanics, so it marks no decision for the second. A learner standing
elsewhere still needs one. The binding returns the aim the learner's fight shows on a tell where
the example makes no ground click, and the framework asks it like any other aim.

#### The step marker (reference)

The hold and its marker are one decision, made once on the tell by `stepMark` in `stepMarks.ts`:
Guided holds for an aimed ground click exactly when it returns a tile, and the view draws that
tile. The marker is always a tile whose plain click the aim takes from where the learner stands.
On the example's own tile it is the example's landing, where a plain click on it answers
(`exampleStep`). Anywhere else `stepFrom` tries, in order: one of the tiles the aim teaches
(`GroundClickAim.marks`) if its click answers and stands the learner on it in time (or, under
`GroundClickAim.cutShort`, whenever its click answers: the next click ends the run early); else the
answering tile nearest the learner that they reach in time; else the nearest tile whose click
answers while they are still on their way. The example's tiles only break a tie between tiles
equally good for the learner. Where any tile of a whole area answers and none is the place to go,
`GroundClickAim.area` holds for the click with no marker, and the instruction says where.

#### Asking while the fight runs on (reference)

A long lesson that stopped for every click would never feel like the fight. A decision marked
`OffsetInput.flow` is asked for with the clock running: the same prompt, marker and judged answer as
a hold (`GuidedView.flow`), and the strip says it as the next one coming, too. Just before the tick
the click must land on, the host asks the session (`LearnerInputGate.tickDue`). Answered, the tick
runs. Unanswered, the fight is held there as for any other decision, so a learner who does only what
Guided shows still finishes. Where the aim says a click a tick later would still answer
(`GroundClickAim.canWait`), the tick runs and the decision is asked again on the next tell. A
decision without `flow` holds on its tell, as always. Use it for the steps between a lap's special
ones, and leave every decision the lesson teaches to hold.

#### One hold, one tick (reference)

An aimed ground click is projected with nothing else moving the learner. An input that could
change where the click goes (a click on a target, a spell, another ground click, the run orb) is
therefore never held for together with it: `heldTogether` in `guided.ts` holds the ground click
with whatever changes nothing about its path (a prayer, gear) and sets the other input aside to be
asked again on the next tell.

Clicks on NPCs of one spawn kind, with the same action and modifier, are one set that Guided takes
in either order (`respond` in `guided.ts`). A lesson whose point is the order judges it in its
goal. A binding whose tells ask for inputs that give the same fight in any order (a prayer and an
attack made on one tick) says so with `Guidance.anyOrder`, and Guided takes them as they come.

An object click is held exactly: only a click on that object answers it. A ground click, even
onto the tile the object is used from, is refused as not using it, and a click on another object
as the wrong object, each with a line that says so. An object the learner's fight does not let
them click on the tell is not held ([Clickable on the tell](#the-example-take-and-decisions)).

### Tips

**What.** A `Tip` is a rule of thumb for one mechanic: one short line (`tipTextProblem`) and the
rule as something to do, `follow(sample)`. It names the checks and the decisions it belongs to. A
binding defines a tip once for its mechanic, and each lesson with that mechanic lists it in `tips`.

**Why.** Advice a learner will repeat must be true, so a tip is executable and certified
([Tell the truth](../design/training-guidelines.md#tell-the-truth)).

**Where and when it shows.** It is shown, never required: with Guided's hold on a decision it
belongs to (`HoldView.tip`), and with a miss of a check it belongs to (`SlipView.tip`,
`ResultReceipt.tip`). It is not shown where it is not true:

- A miss whose cause the tip does not answer declines it (`MissReason.untipped`).
- On a ground-click hold the framework follows the tip's own rule on the tell and shows the tip
  only when what the rule says to do, from where the learner stands, is a click the hold takes
  (`withTip` in `guided.ts`). An aim can also decline it (`GroundClickAim.untipped`).

### Variations

**What.** A Tech may declare two or more `variations`: named worlds of the same lesson (or one alone,
naming its `setup`: the whole lesson is on that choice of the course's filter). A
variation may replace the situation and the example of any section; what it does not name it
inherits. Sections, starts, goals, guidance and comparability belong to the lesson and
are shared. `variationsOf(tech)` returns every world as a Tech of its own (`techVariation` makes
one, with its index in `variation` and its `setup`).

A variation may also carry:

- `teaching`: a partial `LessonTeaching` merged field by field over the Tech's own
  (`resolvedTeaching`), for a world whose opening or result reads differently
  ([Teaching](#teaching-search-words-and-the-course-menu));
- `setup`: its choice of the course's setup filter ([Setup filter](#setup-filter));
- `markers`: its own places (`LessonPlaces`), replacing the Tech's `markers` as a whole, never merged
  with them (a Tech with a pack takes none: every world shows the pack);
- `aliases`: words a learner searches that world by ("east hit");
- `watchFirst`: Watch opens on this world rather than on the first (at most one per `setup`).

**Why.** Where the fight deals one of several forms the player must read, a drill that always
plays out the same way trains memory of the drill
([Coaching and judging](../design/training-guidelines.md#coaching-and-judging)).

**How each mode treats them.**

- Drill and Guided play the setup of the example the learner was shown (its `setup`: the same wall),
  and pick a world of that setup for every attempt, a retry included, independently of earlier
  picks (`dealt` in `session.ts`). Only the setup follows the example: every outcome dealt on it stays
  in the draw. A lesson whose worlds name no `setup` deals all of them, and the learner can ask for
  every setup mixed ([Setup filter](#setup-filter)). The pick comes from the platform's crypto source
  (`randomVariation` in `session.ts`), never the engine's randomness; tests inject it
  (`pickVariation`). Nothing names the world before the fight shows it: ahead of a decision's tell the
  prompt is shown only when every world would show the same one.
- The example shown is the one the session's Watch is on or was last on. A session started afresh is
  given it as `variation`: the one the chooser shows where practice was pressed
  (`LessonLaunch.variation`), else the lesson's last one in this app session if the filter keeps it.
  With none, it is the world Watch would open on.
- Watch shows one world and names it: at first the one marked `watchFirst` among those the launch keeps,
  else the first of them (`watchOpensOn` in `tech.ts`, for the session and the chooser alike), afterwards the one
  the learner asks for (`watch(variation)`, `openExample(variation)`). It never moves on to another
  world by itself. Review replays the world that was played.
- Each world is validated, pre-rolled and certified on its own. Progress is kept per lesson.

A variation cannot change the encounter's constructor options, because the app plays every world
on the engine already mounted; `tech()` refuses one that does.

**Per-world markers.** The static markers shown are the shown world's `markers`, published as
`TrainingSessionView.markers` (Review shows the reviewed world's). `useTraining` draws only that set
while Marked tiles is on, so a lesson whose worlds stand at different walls marks only the wall in
play. Worlds of one `setup` and `arrangement` (every world, when none names one) must mark the same tiles: a marker
that told them apart would give away which outcome the fight deals before it shows it. `tech()`
refuses any other.

### Setup filter

**What.** A course may declare one setup distinction a learner can filter its lessons by
(`TrainingMenu.filter`, a `SetupFilter`: a key, a label, at least two `SetupChoice`s, such as
which wall the Great Olm is on, and `everyLabel`, the name for practicing all of them mixed: "Both
walls"). Each world of a lesson states its choice as `Variation.setup`. A
setup is authored, never inferred from a variation's name, and never an outcome the learner must
read.

**Rules.**

- Every variation of a Tech names a `setup`, or none does (`tech()`). A lesson whose worlds name none
  has no setup dimension and is never restricted by a filter.
- Each `setup` is one of the choices its encounter's filter declares; an encounter that declares no
  filter has none (`validateCatalog`).
- An applied filter is an `ActiveSetupFilter`: the exact encounter kind, the key and one choice, or
  `EVERY_SETUP`. That one mixes the setups: Guided and Drill deal any world, and the example opens on
  its usual one. It is not the same as no filter, under which they keep to the example's setup. No
  choice may use its id (`validateCatalog`).
- A world may also name its `Variation.arrangement`: which of the lesson's own arrangements it is, seen from
  the start and never an outcome (which of Olm's hands the learner attacks). Every variation of a Tech names
  one, or none does. The course has no control for it: the learner picks it with the lesson page's example,
  and Guided and Drill keep to it, under `EVERY_SETUP` too. Worlds of one setup and arrangement mark the
  same tiles.
  `eligibleVariations(lesson, filter)` resolves it to `unfiltered` (no filter, or no setup
  dimension), `filtered` (the worlds on the choice, in order, possibly none; all for `EVERY_SETUP`) or `invalid` (another
  encounter's filter, another key, or an undeclared choice). An invalid filter is never treated as
  no filter.
- `launchWorlds(lesson, filter)` is the set a launch may play. It throws for an invalid filter and
  for a filter none of the lesson's worlds is on: that lesson is not launched, and no other world
  stands in. `useTraining.startTech` calls it before touching whatever runs, so a refused start
  leaves the current activity as it was.
- The session snapshots the filter at its start: every attempt, re-arm and retry picks among the
  kept worlds, and Watch refuses a world outside them. A filter wins over the example last shown.
- The course page's filter, a button with the filter's own label ("Wall"), offers each choice and
  `everyLabel`, none pressed by default, and shows the applied one as a chip that removes it. Removing
  it, or mixing the setups, opens the example on its usual setup, even when it is paused on another one.

### Purpose, topics, paths and practice offers

Four optional fields place a Tech in the chooser. None of them locks or completes anything.

| Field | Meaning |
|---|---|
| `purpose` | What the player wants from it, one of `TECH_PURPOSES`: `learn` (a path that builds the real fight one mechanic at a time), `fight` (the real thing to its end), `drill` (one mechanic, short and repeatable), `method` (a named way of playing the fight) |
| `topic` | One short label for the mechanic or style it is about |
| `about` | One line: what this exercise has the learner do. The lesson page shows it as the goal, and search reads it |
| `buildsOn` | The id of a Tech of the same encounter that this one adds to |

A binding lists its topics in the fight's teaching order (`Situation.trainingMenu.topics`);
`topicOrder` in `sessionView.ts` gives that order to a chooser. Each is a `TrainingTopic`:

| Field | Meaning |
|---|---|
| `payoff` | What the method or mechanic gets the player, in one line |
| `intro` | Optional: when to use it, or a caveat, in one paragraph |
| `alternatives` | Set when its lessons are independent ways to do it, not successive steps: the id of each, in the order to offer them |
| `listHeading` | Optional, presentation only: the heading its methods are listed under; absent, the topic |

Each piece of text answers one question, and none repeats another: `trainingMenu.intro` orients the
learner to the whole fight, a topic's `payoff` and `intro` say why and when, a Tech's `about` says what
this exercise has them do. How to do it is in the example, not here
([Where each kind of text goes](#where-each-kind-of-text-goes)). `about` names only what the lesson
judges: a reminder is not part of it. The chooser shows a method's payoff and intro over its steps and
`about` as the selected lesson's goal. `listTechs` gives a chooser `topicInfo` and `about`, and its
search reads the title, the topic, both of its lines and `about` ([Search](#search)).

A Drill starts again by itself, except in a whole fight (purpose `fight`) and in a lesson with
`pauseAfterAttempt`, which rest at their end (`drillRepeats`, [Endings](#endings)). The rail
says which from that one rule (`drillDetail`).

**Paths.** An encounter has at most one introductory path: its `learn` Techs, in `buildsOn` order.
Each method is a path of its own: the `method` Techs of one exact encounter kind (a contract is
another kind than its base fight) and one `topic`, which is the method's name. Its steps follow
`buildsOn`, so a method is built up step by step with no other field, registry or stored state; a
one-lesson method is valid. A drill that shares a method's topic is not one of its steps.
`buildsOn` across groups stays a link only: a method's first step may build on a step of the
introductory path or of another method without joining its numbering. A path never locks, gates
or completes anything, and a step's progress is its own Tech's (keyed by id and `goalVersion`).

**Alternatives.** Where a method's topic sets `alternatives`, its lessons are ways to choose between
(one side of the arena or the other), not a path: the chooser lists the method once, its lessons
unnumbered, and trying one never makes the chooser suggest another. None builds on
another of them; each may build on a lesson of another topic. Each stays a lesson of its own, with its
own title, progress and results.

`tech()` refuses a method without a topic, or whose binding does not give its topic a one-line
`payoff`. The catalog test (`validateCatalog`) refuses, for each method, more than one first
step (a step building on no step of the method), none, and two steps building on one step; for
alternatives, one building on another, a list that is not exactly the method's lessons, fewer than two
and one listed twice. It also refuses two descriptions of one topic on one
encounter kind. Each error names the method or topic, its Tech ids and the fix. Outside a method a
Tech may have several that build on it: a step of Yama's path and a Shadow Crash drill both build on
`yama-mage-crash`.

**Practice offers.** A required check may name the lesson that practices its mechanic alone
(`practicedIn`). A miss's receipt then lists that lesson (`ResultReceipt.practice`, titled by
`practiceOffers`), unless the learner is already in it. The offers are read from what the miss
settled with (`practiceRefsFor`): the verdict's own check, then every required check each settled
cycle report has against it. An offer is never required, counted or stored.

A miss shows one next step (`MissNextStep`). In a recovery lesson that is the example of the way back (below);
otherwise it is the one lesson offered ("Practice: <title>"). Where only one of the two is to be had, it is
that one. Several offers are a choice and stay in Results, as does whichever of the two the miss does not
show. Open-ended practice has no verdict to show it on, so its live miss carries what the receipt will
offer for that check (`SlipView.help`). A one-shot attempt offers nothing before its verdict. The offer
opens on the setup the miss was made on (`MissHelp.setup`).

**The way back.** Practice taken up from a miss keeps one return address, `LessonReturn`: the lesson left,
its mode and its setup. `useTraining` owns it (`returnTo`). It lasts through the practice's retries, misses,
mode changes and new starts, and practice offered by the practice's own misses keeps the first address, so
there is never a chain of them. It ends when the way back is taken, when any other lesson starts, and when
training ends. Looking at another lesson's example beside the chooser leaves it alone, and closing the
chooser without starting anything changes nothing. It is never stored. Going back starts that lesson again,
never at the old playhead, through the same leave confirmation as any launch. Once the practice's Drill is
clean or its Guided has played through, "Back to: <title>" is the main action; until then the rail's top row
has it ("Back to lesson"). It never changes how long a result
shows before the next attempt.

**The example of the case a miss was.** A lesson with several cases says which one a miss was only once the
fight has shown it. `caseTell` reads that off the lesson's own worlds: of those with the same setup and
arrangement, two part where their examples first ask for something different, or, where the examples
agree throughout, in what was played before the learner took over. Cases that differ only in a roll
still to come have no tell. Past the tell, the miss carries `matching`, and Results and Review, and the miss
where it is the next step, open that world's example, held at its start: "Show this case done right", or "Show how to recover" for a
lesson with `recovery: true`, whose worlds open after a mistake or on a wait.

The catalog test checks that every `buildsOn` and `practicedIn` names a Tech of the same encounter.

**Separate practice.** `practiceFor: '<lesson id>'` marks a lesson that exists only for such an offer: part
of a longer lesson, on its own. It is on no list, path, count or search, starting it leaves the practice
path alone, and a clean result offers the lesson it is for (`practiceReturn`). Its progress is its own:
passing it is never an attempt at that lesson. The catalog test requires that the lesson it names sends
one of its checks there, as nothing else opens it.

Where that lesson has arrangements, `practicedOn` names the one that practices the check. The offer then
opens on its example, on the setup the miss was made on (`PracticeRef.on`, `PracticeOffer.variation`).

**Laps with a sign.** Where players write a method's lap as named parts ("LR - 2 - PULL"), the lesson gives
it as `Tech.lap` (`LapSign`): the sign, the parts this lesson plays in its order, each with its meaning and
its casts, and the part it starts at. `follow` starts one reading of a fight, given each sample in turn,
and says where the learner is: before the start, in a part with so many casts made and the next part,
back at the first, or off track and why. It reads what the fight shows, never the example or a timer of
its own, and it judges nothing. The session follows each run from its seek and shows it as
`TrainingSessionView.lap` (`LapView`), in Watch and Review for the frame on screen.

**Is this a good lap.** Where what the opponent does tells a learner whether their lap is a good one, the lesson
gives that reading as `Tech.check` (`LapReading`). `follow` starts one reading of a fight, given each sample in
turn, and answers with a `LapCheck`: its `state` (`open` while there is nothing to say, `good`, or `fix`), what
`happened` in a few words, and the `answer`, what to do about it, or null. `before` is the one shown until a run
has a sample. The content owns every word, since the framework knows nothing of what the opponent can do. It
reads only what has happened in the learner's own fight, never the example or a step of his cycle still hidden
from them, and it judges nothing. The session follows and captures it with the lap's sign, and shows it as
`TrainingSessionView.check` in Watch, Guided, Drill and Review; it is null once an attempt is over. The lesson's own
text uses the same words, so what is shown needs no label (`lapCheck.ts` of the Great Olm's lessons).

**Counts.** A lesson timed on a count gives it as `Tech.count` (`TickCount`): `starts(sample)` says when a
count's 1 is, or gives the number itself where the fight shows its own clock on every tick, and `length` is
its last number. The session publishes it as `TrainingSessionView.count` (`CountView`) from the first sample
of the fight, and `countNumber` reads the number on screen. A lesson that is one of those numbers also sets
`beat`: the number to click on and what happens on the last. The rail then draws the count as `CountBar`,
the rhythm bar with a number in each cell, in Watch, Guided, Drill and the Lessons page's example. In
practice it takes the place of the cycle's bar, under the same help toggle. `starts` reads the fight's own
state, so the count cannot drift from it: `olmCount` reads Olm's head, and `turnTiming.test.ts` checks it
against every action he takes, the ones that show nothing included. A click made on `clickOn` lands on the
next.

**Retired lessons.** Stored progress names lessons by id, so a lesson that takes another's teaching in
lists its id in `replaces`. A practice path that began on the old lesson then goes on from the new one
(`RETIRED_LESSONS` in `catalog.ts`, read by `trainingCourses.ts`), and Continue is never empty. Raise the
new lesson's `goalVersion` if what it judges changed. The catalog test refuses an id that is still in the
catalog, or that two lessons replace.

### Teaching, search words and the course menu

None of this is a simulation input; it is the reading copy the Lessons surface, the rail and search
use.

**Teaching.** `Tech.teaching` is a `LessonTeaching` of up to three one-line fields, in the order a
lesson says them (`TEACHING_FIELDS`). Only `focus` is required:

| Field | Says | Shown |
|---|---|---|
| `opening` | Optional. The state the example starts in, where it changes what the learner understands | With `focus`: the chooser's preview pane (`LessonStudy`) and the Watch cue before and during play (`watchCue` in `stripModel.ts`) |
| `focus` | What to notice, and what to do about it | As above |
| `ending` | Optional. What the example showed, where that is not plain from watching it | The Watch cue once the example has ended |

`tech()` checks that every field given is one line, on the Tech and on each variation's partial
override. That a lesson has its `focus` is separate: `missingTeaching` in `catalog.ts` names each world
whose resolved teaching has none, and `catalog.test.ts` requires it to be empty for every shipped
lesson. `validateCatalog` does not, so the framework's own test Techs may go without teaching.

**No disclosure before the tell.** A variation's override can name the outcome the learner must
read ("East: the hit lands on you"). Watch says the shown world's resolved teaching
(`WatchView.teaching`), since Watch names its world anyway. Guided and Drill only ever get the
Tech's own teaching, never an override (`TrainingSessionView.practiceTeaching`, null outside them),
and the rail names no world in practice (`variationLabel`). So Tech-level teaching, titles, `about`,
`aliases` and every other text a drill shows must hold for every world.

**Search words.** `aliases` on a Tech, on a variation, on a `MethodDetails`,
on a `SetupChoice` and on the course's menu are other words a learner searches by. Each must be
one line (`tech()` checks the Tech's and its variations'). `searchLessons` also reads titles,
teaching, variation names and the menu's text ([Search](#search)).

**The course menu.** A binding's `Situation.trainingMenu` (`TrainingMenu`) is the course's shared
reading copy, shared by the encounter kind's Techs:

| Field | Meaning |
|---|---|
| `summary`, `subtitle`, `intro` | The course's learning outcome (shown in the directory), its subtitle, and the principle shown above its lessons |
| `topics` | A `TrainingTopic` per topic its Techs use, in the fight's teaching order (`topicOrder`): [its fields](#purpose-topics-paths-and-practice-offers) |
| `aliases` | Other words the course is searched by |
| `startHere` | The lesson a beginner starts with (`techId`), and the search terms that mean "where do I start" (`terms`) |
| `methods` | `MethodDetails` per method topic: its `target`, `weapon` (and `weaponItemId` for its icon), `where` for a setup the weapon doesn't tell apart (West wall), `speedTicks`, `aliases`, its count per cycle (`pattern`, an `AttackPattern` such as 3:0 with what it means) and `fullCycleTechId`, the step that demonstrates the whole cycle and is shown before the isolated steps without reordering them |
| `filter` | The course's one `SetupFilter` ([Setup filter](#setup-filter)) |

`validateCatalog` (`menuProblems`) checks that what a menu names is real for its exact encounter
kind: each `methods` key is the topic of that kind's `method` Techs, each `fullCycleTechId` is a step
of that method, `startHere` is a Tech of that kind, a filter has a key and at least two unique
choices, and every variation's `setup` is one of its choices.

A Tech may also name its `exerciseGroup` (the exercises of a course it is listed with, such as
"Specials"), `recovery: true` (its example is the way back from a mistake or a wait, which words a miss's
[matching example](#purpose-topics-paths-and-practice-offers)) and `presentation: 'phase'` (a
stand-alone practice of a phase of the fight, listed with the phases).

### Cycle study

**What.** `Tech.study` (`CycleStudy`) marks one whole repeating cycle for studying in Watch: its
`lengthTicks`, its `marks` and optionally `clipStartOffset` and `emphasis`. A `StudyMark` has an
`offset` in ticks after the authored cycle's start sample, `by: 'opponent'` for the opponent's
actions (drawn in his color), a short `tag` that names the action in the row above the lesson's text
("Swing & run", "Olm attacks", "Repeat"), where the current one is lit and any can be tapped to go to it, a `label` that names the action ("Second swing: run now") and an
`observation`. A moment has one mark: where the opponent acts on the learner's tick, the learner's
observation says both. `repeat` marks the next cycle's first action, `lengthTicks` after this one's, so
it is drawn as the pattern starting over (`StudyMarkView.repeat`) and not as one more action.
`emphasis` lists the marks this lesson is about. `clipStartOffset` says where in the study cycle the lesson's
example starts, for a lesson that teaches part of it. It is negative where the example starts at the end of
the cycle before (`olm-melee-special`).

**How it maps.** Watch aligns offset 0 on the first cycle its demonstration opened, less
`clipStartOffset` (`studyView`). Each mark gets the transport frame whose tick is its sample, or no
frame when it lies outside the example's playable span: such a mark is context only and cannot be
sought. `StudyView.current` is the latest mark at or before the shown frame.

**The Watch-only continuation.** A study of the whole cycle (no clip) can have marks past the
judged end, such as the next cycle's first action. Watch then plays on past the judge's end: the
first cycle's own example again, `lengthTicks` after it started, through the study's last mark
(`continuationOf`, `continuationEnd`). It does so only when that example clicks nothing the next cycle
would have to produce (no `spawned` target). The judge, Guided and Drill never see it.

**Verified offsets.** Nothing in `tech()` checks that a mark's offset lands on the action it names.
Each study is proved on the engine by a content test: the Great Olm's `watchStudy.test.ts` replays
each world's Watch and checks that every mark it can seek to lands on the committed action it
names.

## How a session runs

### Lifecycle and ownership

`TrainingSession` (`session.ts`) is one learner's time with one Tech. It touches the outside world
only through `TrainingHost` (`host.ts`), which the app implements over the mounted engine and tests
fake over a headless one. The user interface renders one immutable `TrainingSessionView`
(`sessionView.ts`), read through `subscribe` and `getSnapshot` and published at most once per
committed tick, plus once per learner action or finished preparation. Its `phase`
(`TrainingPhase`) says what the session is doing.

- **Preparing.** Entering a mode holds the fight clock, obtains the example's performance
  (`host.performance`, the pre-roll) and then applies the situation (`host.prepare`). Both are
  quiet, and preparations run one after another.
- **Generations.** Every attempt, mode switch and exit takes a new generation. Ticks, timers and
  deferred work from an older one are ignored. Every retry and re-arm goes through `host.defer`,
  so none runs inside tick handling.
- **Covered.** While a covering modal holds the fight, the host holds training still: timers pause
  with their remaining delay, deferred work and setups wait, and no ticks arrive.
- **Errors.** A setup failure or an internal error is the `error` phase with a plain message. It
  is never a miss.
- **Switching.** Modes switch at any time in any order. Restarting, switching or leaving is never
  a miss. Before a live open-ended run is dropped, the cycles it had already decided are counted
  once (`closeRun`); an undecided cycle scores nothing.

### What each mode does on a tick

The host delivers one `HostEvent` per committed tick. `TrainingSession.observe` gives the sample
to the run's judge and hands the `JudgeUpdate` to the mode's own handler.

- **Watch** (`onWatchUpdate`). Learner input is blocked and the clock runs by itself (`ClockPace`
  `self`). On each tick the session feeds the example's next inputs to the engine as the player's
  own (`host.feed`) and shows the frame. Pause, step, scrub and replay move one playhead over the
  demonstration's frames (`TransportView`). See [Watch in detail](#watch-in-detail).
- **Guided** (`onGuidedUpdate`). The clock follows the player's own auto-advance setting
  (`ClockPace` `player`). On each tick the session resolves the tell
  ([below](#resolving-a-tell)). When it holds, it stops the clock, suspends fight audio and
  installs a `LearnerInputGate` that decides each gameplay intent: pass it, drop it, or accept it
  and stage it for the next tick (`respond` in `guided.ts`). Installing the gate drops any input
  still in flight. A wrong answer changes nothing in the fight and gets a short explanation. When
  the answer is complete the clock is released. A miss or a reminder is said as a note and guiding
  continues ([Coaching and judging](../design/training-guidelines.md#coaching-and-judging)).
  Opening panels and moving the camera are never gated.
- **Drill** (`onSoloUpdate`; the mode is `solo` in code). Input is allowed and the clock follows
  the player's setting. The session shows the prompt the learner's own fight asks for, publishes
  each slip as it is observed (`TrainingSessionView.slip`, and `missed` for what the Drill is
  saying of it), captures frames for Review, and settles units: a closed cycle in open-ended
  practice, otherwise the whole attempt. A miss never pauses the fight.
- **Review** (`review`). Opens only when the learner asks. It scrubs the learner's own captured
  frames of the miss, at most `REVIEW_FRAME_LIMIT` of them, with the example aligned on the
  reviewed cycle. Only the most recent miss keeps frames. Review is a hold over whatever runs,
  never a new start: the clock stops, learner input is blocked, the session's timers stop (a
  re-arm's wait starts again in full afterwards), and the run, its judge, the world and any setup
  under way are kept. `closeReview` returns to the same attempt (`TrainingSessionView.reviewReturn`
  names it); a mode switch or a new start closes Review instead.

### Watch in detail

**The held opening.** Watch never starts moving by itself. Opening it (`openWatch`) first replays
the whole demonstration quietly, then sets the fight on its opening, holds the clock and feeds
nothing: `WatchView.state` is `opening`, the settled first frame. Only a deliberate Play moves it.

| Entry | Does |
|---|---|
| `openExample(variation?, position?)` | Opens Watch on a world and rests on its held opening. With `position`, restores a paused example on that frame instead (below). Also from Watch itself, which it opens afresh. |
| `watch(variation?)` | The deliberate Play. From another mode, an error or another world: opens that world and plays it once ready. In Watch being prepared, plays once ready; resting on the opening or paused, plays from the frame shown; ended, plays the same world again from its start. Closes Review. |
| `play`, `pause`, `step`, `seek`, `replay` | Move the one playhead. `replay` plays the same world from its first frame; nothing is picked anew. |

The world is the one Watch opens on (`watchOpensOn`) until the learner asks for another; Watch never rotates
worlds and never loops. Played to its end it rests on the held ending (`state` `ended`) until the
learner plays it again. A **preview** is Watch beside the chooser (`startTech(id, 'preview')`): the
same rules, opened on its held opening or played once, as the launch asks.

**Played on from as shown.** A situation often ends on a tick that moved someone: the run to the tile
the lesson starts on. That movement was never shown, so the opening shows its tick finished, every
actor standing where the tick left it, and nothing moves before the next tick does. `SceneArrival`
(`src/core/sceneArrival.ts`) decides it for everything training displays: a tick reached by a cut (an
opening in any mode, a re-arm, a replay, a seek, a step back, a restored frame) is shown finished, and
stays so as Play hands the frame over to the live fight on the same tick. A tick that follows the one
shown (live play, a step forward) plays its movement as in any fight. `GridProviders` hands the answer
to the views (`sceneSettled`), whose clock then draws the scene at the end of that tick. Time itself
runs on (`TickProgressStore.getSnapshot`), so the example's pointer still travels to a first click made
from the opening.

**Quiet reconstruction.** Every Watch position comes from one reconstruction (`replayWatch`): the
world's situation applied again from tick zero (`TrainingHost.reconstruct`) and its example played
on each sample as live Watch plays it, with a fresh judge observing, either to the end (keeping
every frame and step marker, for the transport) or to one frame. Nothing is shown, heard, said,
clicked, judged or stored meanwhile. Play from a frame the live engine does not stand on
(`playFrom`) reconstructs to it while that frame is shown, then plays on live from there; anything
newer (a pause, a seek, a switch) drops it.

**Restoring a paused frame.** `openExample(variation, position)` (from `TrainingStartOptions.resume`)
reconstructs the fight quietly to that frame and shows only it, paused, with its cue and markers
(`resumeWatch`). It falls back to the held opening for a position with no paused frame (out of range,
or the last, which is the held ending), for a reconstruction that fails, and for one whose tick does
not match the frame's.

**What Watch publishes.** `TrainingSessionView.watch` (`WatchView`) carries the `state` (`opening`,
`playing`, `paused`, `ended`), the shown world's index, its resolved teaching, and `study`: the
Tech's cycle study mapped onto this playback (`StudyView`: the cycle's length, each mark as a
`StudyMarkView` with its seekable `frame` or null and whether it is emphasized, and the `current`
mark), or null without one ([Cycle study](#cycle-study)). The frames include the Watch-only
continuation where the study has one.

### Resolving a tell

What a tell asks is decided once, by one headless function: `resolveTell` in `guided.ts`. It takes
the example's beat at this offset in the learner's fight, the cycle's inputs still waiting from
earlier tells, what the binding's guidance says applies, each ground click's aim with its marker
and tip, and whether what would be held can be clicked at all. It returns a `Tell`: what is held,
the prompt, what was skipped and why, and what waits on.

Guided installs the result. A Drill shows its prompt and marker. A control advances it tell by
tell to the one it asks about (`guidedAnswerOf` in `controls.ts`). Watch plays the authored
performance and takes only its markers. Because all of them read the same answer, none can
disagree: where Guided declines a hold, no prompt for it is shown in a Drill either.

### Judging and results

- **Assisted.** The ghost and Drill step markers change what a drill is. A unit played with either
  on is assisted: it is shown, marked as assisted, and not stored as progress (`countUnit`). A
  unit's assisted status freezes once its result can no longer change (`JudgeUpdate.final`).
- **Receipts.** Each settled unit files a frozen `ResultReceipt` in a session-owned list of at most
  `RECEIPT_LIMIT`: its outcome (clean, miss or interrupted), a miss's reason and tip, up to
  `RECEIPT_SLIPS` distinct slips, its cycle reports, the ending that stopped it, and any practice
  offers. A Guided run files only the ending that stopped it. A Drill receipt also keeps its `aids`
  (`ReceiptAids`: whether the ghost and whether the step markers were on at any point while its
  result could still change), fixed when it settled, so Results can say which aid kept it from being
  recorded after the learner has turned it off.
- **Recording at settlement.** A unit is recorded (`countUnit`) when it settles, whatever the learner
  does next. Leaving a live Drill (a switch, a new start, exit, or Review giving way to one) goes
  through `closeRun`: an open-ended run counts the cycles it had already decided, and a one-shot
  attempt whose verdict can no longer change (`run.final`: a miss already decided, or its last cycle
  passed) is settled as at its end, so an early stop after a final miss is still one recorded miss.
  An attempt stopped before its verdict is final scores nothing.
- **What the view says of results.** `TrainingSessionView.latestJudged` is the latest clean or miss
  receipt, assisted or not; it stays through retries, re-arms and mode switches until another unit
  settles. `runningAttempt` is the unit running now, as its receipt will number it (a live Drill's
  judged unit, or the session's Guided run), and null when nothing runs (ready, a verdict, Watch, an
  error, Review). In Results only the latest judgment drives practice actions (Next, Retry); Review is
  always for one exact receipt (`review(receiptId)`, `canReview`), and only the most recent miss can
  be reviewed.
- **Review returns.** Review is non-destructive ([above](#what-each-mode-does-on-a-tick)). While it
  holds, `TrainingSessionView.reviewReturn` names what Back returns to: the held mode and its attempt
  (the running attempt; in a Drill's verdict the attempt just settled; otherwise the one Back leads
  to next).
- **Retry unaided** (`retryUnaided`) turns the ghost and the Drill step markers off (they stay off,
  as any toggle does) and starts exactly one new Drill attempt on a world the launch's filter keeps.
  The unit in progress keeps the assisted status it had. Results offers it after an assisted unit.
- **Re-arming.** A lesson that repeats starts again by itself. Open-ended practice goes on from
  cycle to cycle. A one-shot Drill shows its result for as long as it takes to read, then sets the
  situation up again (`resultWaitMs`): a miss by its reason and tip (`missWords`), a clean result by its
  title, ending and next lesson, or why an assisted one was not recorded (`cleanWords`). The view
  carries the wait (`verdictWaitMs`). A restart never waits.
- **Guided's end.** A Guided run played through is set up again and waits on the ready state
  (`GuidedView.playedThrough`). One that ended before its authored end is set up again and guided
  from its first decision, with a note saying why.

### Timing and reading rules

Nothing the framework says while the fight runs changes faster than it can be read
([Reading](../design/training-guidelines.md#reading)).

- `readingTicks` in `reading.ts` gives how long a line on the rail stays: a time per word, an
  allowance to notice it, and a minimum (`MIN_READ_TICKS`).
- `Spoken` in `spoken.ts` is one channel of such lines, one at a time. A line said while another
  is still being read waits its turn and then has its own full time. It is dropped if its turn has
  not come within `NOTE_WAIT_TICKS`. The session has two channels: the note between decisions
  (`NoteView`) and a Drill's miss. A note is never shown during a hold.
- The rail has one line between decisions, first claim first (`railNote` in `stripModel.ts`): a
  Drill's miss, nothing else under an ending that rests, why Guided skipped a decision, the note,
  and last why the ghost is the example only (`referenceNote`). That last is timed by the session
  against this order rather than by a channel of its own: it is read only on ticks the line is
  free in a live fight (never in a hold), stays while its reference lasts, and after it for the
  rest of its reading time counted in ticks shown. If its reference ends before it got the line,
  or something takes the line after its reference ended, it is not said. Turning the ghost on
  during a reference says it at once; turning it off drops it.
- A line over a figure's head has a shorter time, its words' alone (`spokenTicks`), since the
  learner is already looking there. The fight is never slowed for one: `spokenLines` in
  `pointer.ts` says a decision's line only if it can stay up for that time from its tell. When two
  lines would overlap, a decision new in this lesson is said before one inherited from the lesson
  it builds on, and between equals the earlier one. Two decisions too close for two lines can
  share one (`OffsetInput.say`).

### Endings

- **`until.ending` and `endsWhen.ending`** are shown when their signal ends the run
  (`TrainingSessionView.ending`) and are filed on a receipt.
- **A short lesson with `pauseAfterAttempt`** holds the fight after the attempt in Drill or Guided.
  Drill records its usual result. Guided shows feedback without counting an attempt. Try again
  resets the situation. Keep fighting resumes from the same tick without judging further play.
  It is available while the fight is still going. If the fight's end cuts the attempt off, the strip
  shows the same verdict and feedback without Keep fighting; once the player has fought on, that
  fight's end is not the attempt's (`attemptEnd.continued`). Lessons with repeated sections or
  ending signals use their own cycle and ending rules.
- **A whole fight** (`purpose: 'fight'`) does not start again by itself. When it ends, in a Drill
  or in Guided, it rests on its ending with the clock held and input blocked until the learner
  restarts (`awaitsRestart`, `holdAtEnd`).
- **A fight that goes on** after its `endsWhen` fact (`fightGoesOn`, with an `ending` that says so:
  "Graardor is dead. The sergeants are still fighting.") stays the learner's in Guided: played
  through to the fact, the run is judged no further, but the fight keeps running with their input
  until they restart, change mode or exit (`GuidedView.handedOver`). A note said before the handoff
  is still read out and gives way; the strip shows the ending only while the fight it describes
  runs, and once that fight ends too (won or lost) the session withdraws it, leaving it in the
  results. `tech()` refuses `fightGoesOn` on a whole fight, which rests on its ending. A Drill
  still repeats after its verdict. Any other Guided run played through is set up again after a
  short pause and waits on its ready state, its ending in the results only: the pause is too short
  to read it.
- **An early end** (a start that never came, the fight's end, nothing judged) is reported as
  `JudgeResult.endedEarly`. A miss is never an early end by itself.
- **Leaving** (`exit`) goes through `host.leave`, which restores the player's own setup and starts
  a clean normal run ([The hook and the host seam](#the-hook-and-the-host-seam)).

### What is stored, and when results reset

| What | Where | Lifetime |
|---|---|---|
| Progress (`TechProgress`): attempts, clean passes and the latest result per Tech, under its `goalVersion` | `progress.ts`, key `TRAINING_PROGRESS_KEY` | Persisted. Written once per unassisted judged unit in a Drill (`recordSoloVerdict`). An entry saved under another goal version reads as absent, so bumping `goalVersion` starts the lesson from zero. |
| The practice path (`PracticePathRef`) | The same store, beside the entries | Persisted. Written only by a deliberate Guided or Drill start of a lesson on a main path (`recordPracticeStart`). |
| Help toggles (`HelpToggles`) | `help.ts`, key `TRAINING_HELP_KEY` | Persisted. Changed only by the learner. |
| Paused examples (`ExampleBookmark`) | `useTraining`'s state | The running app session only, never stored ([below](#paused-examples)). |
| Receipts, recent results, the reviewable miss, the last verdict, `latestJudged` | The session object | Gone when the session ends: on exit, or when another lesson starts. |
| The fight's recording | Not kept | A training run is recorded under the `training` run purpose (`RunPurpose` in `src/hooks/useReplay.ts`): only a bounded display history (`TRAINING_DISPLAY_FRAMES`). |

A lesson that pauses for results offers **Save replay** until the player retries or keeps fighting.
After that the recording is no longer the attempt's alone, so it is not offered again.
[The download](../../src/replay/lessonReplay.ts) uses the attempt's display frames for a
standalone HTML tile viewer. It includes positions, steps, attacks, damage and visible lesson
markers. It opens locally and sends no data to a server. It carries no input stream or run
bootstrap and cannot be used for takeover.

Progress counts are facts shown to the learner. No streak, best or record is kept. Watch, its
preview, Guided and Review count nothing and write no progress.

**The latest result.** `TechProgress.lastResult` (`TechResult`) is the latest recorded unit's
outcome, clean or a miss, with the miss's short reason when the verdict gave one. It is replaced by
every recorded unit and read by the Lessons surface's last-miss link. `hasRecordedAttempt` says
whether any lesson has a recorded attempt; until one does, the view's `practiceRuleDue` asks the
rail to say what counts before practice.

**The practice path.** The store keeps one `PracticePathRef`: the course and the first step of the
main path (the introductory path or one method) the learner last deliberately practiced.
`practicePathOf` in `trainingCourses.ts` gives the path a lesson is a step of; a lesson on no main
path (a whole fight, a drill, a phase, a Tech without a purpose, a tour) gives none and never replaces
the stored one. The session calls `PracticeLinks.started` once, when the learner's first Guided or
Drill start's setup succeeds; never for Watch, a preview, a recording or a retry. Watching, verdicts and resetting one Tech leave the path
as it is. Both `lastResult` and `path` are optional fields of the same version-1 store, so a store
written before them loads unchanged.

**Next step and last miss** (`trainingCourses.ts`), from progress under each lesson's current goal
version and the stored path:

- `nextStep` is the one lesson to go to next on a course. On the course's practice path: its first
  step, in `buildsOn` order, not yet tried. Once every step is tried, a lesson elsewhere on the page
  not yet tried (in the order of the starting suggestion), else a step of the path again, marked
  `revisit`: its last missed step, else its first. Without a path on this course: the page's starting
  suggestion, marked `revisit` when tried. Attempts count, not successes.
- `lastMiss` is the path's step whose latest result was a miss, the furthest along when several
  were, with the miss's reason; null without a path or a missed step on it.
- `coursePractice` in `useTraining.ts` reads both for the stored path's course, for the Lessons home's
  Continue and last-miss link; both are null without a stored path, so neither follows a preview or
  the course on screen. The session reads `nextStep` (`TrainingSessionView.next`) when it opens, on
  its first deliberate Guided or Drill start, and after each recorded attempt, for Results' Next.

A change to an encounter made for a lesson (a new resolution fact, for example) follows
[Replay compatibility](../agent-reference.md#replay-compatibility) like any other encounter change.

## Training in the app

### The hook and the host seam

`useTraining` (`src/hooks/useTraining.ts`) owns at most one session. `AppTrainingHost`
(`src/hooks/trainingHost.ts`) implements `TrainingHost` over `TrainingRunSeam`, the one seam
`useSimulationWiring` lends training.

- **Starting.** `startTech(id, mode, options)` takes a mode (`watch`, `preview`, `guided`,
  `drill`) and `TrainingStartOptions`: the Watch world (`variation`), `watch: 'open' | 'play'`, a
  paused example to restore (`resume`) and the course's setup `filter`. It refuses a
  filter or a world the launch may not play (`launchWorlds`) before touching anything. It then ends
  any tutorial or tour. If the lesson's encounter is not the settled scene, the hook enters it the
  ordinary way and starts once it has settled. It then claims the run (`seam.claim`, which captures
  the player's own setup to restore later) and constructs the session, handing it the Tech the
  lesson builds on and the lesson's `PracticeLinks` (`practiceLinksOf`).
- **Previews.** `previewing` says a preview runs or waits for its encounter. `endPreview` ends only a
  preview, so a start made in the same handler is left alone.
- **While training holds the run.** Boss HP controls and encounter commands are refused, restart
  controls go to the session, and changes made in the drill (attack style, autocast) are not saved
  as the player's. The Loadout launcher is withheld, since the run's gear is the lesson's.
- **Input.** Blocked or gated learner input is decided at gameplay intent ingress, before input
  lag and previews (`LearnerInputPolicy`).
- **Display.** Watch and Review show a captured display frame in place of the live fight
  (`presentedFrame`).
- **Camera.** Each world set up for the learner (an example's opening, a Guided or Drill attempt, a
  retry) is published as a new `lessonOpening` with its state, since its tick is the end of a quiet
  seek and not the fight's first. `Grid` aims the camera at that world's opening view
  (`encounterDefaultCamera`) before its first frame when the view differs from the last opening's, or
  when the fight shown since then had left it. On the same view the learner's own angle and zoom
  carry over. A quiet reconstruction (scrubbing, Play from a seek) publishes none, so it never moves the
  camera. Review publishes the miss's world while it is open (`reviewedWorld`): one on another view than
  the current attempt's is seen from its own, and the learner's own camera comes back exactly as it was
  when Review closes, however it is left. A miss on the same view leaves the camera alone.
- **Leaving.** `seam.leave` restores the player's setup on the engine training claimed and starts
  a clean normal run. Loading any other scene ends the session and only drops the hold
  (`seam.release`), since the new scene is built from the player's own setup.

### Finding a lesson

The chooser is `TutorialPickerModal` (`src/components/TutorialPickerModal.tsx`). It lists the
simulator's tours and one row per trained base encounter. `trainingFights` in
`src/components/trainingCourses.ts` groups the discovered Techs by base encounter kind, in the
encounter registry's order, and is the one owner of which fight a Tech belongs to. Lesson rows
read current progress when a fight's page opens (`listTechs`).

- **Lessons home** pins, when it has them: the course to continue (the stored path's `nextStep`,
  "Continue", with "Next" or "Revisit" and the step's title) or else the course with a `startHere`
  ("Start here"); the most recent paused example ("Paused example: <lesson>"); and the stored path's
  last miss ("Last miss: <lesson>", with its reason). Then every course and the simulator tours
  (`coursePractice`, `pausedWorld`).
- **A course page** is built by `coursePlan` in `LessonCourse.tsx` over `trainingIndex`: the
  Walkthrough (the introductory `learn` path in `buildsOn` order), Methods (each `MethodPath`: its
  steps in `buildsOn` order, its topic's `payoff` and `intro`, its `MethodDetails` and whole-cycle
  step), Exercises (drills and Techs without a purpose, by `exerciseGroup` or topic in the binding's
  order), Phases (`presentation: 'phase'`) and the Full fight. A method of more than one step is
  numbered like the path; a one-lesson method is not, and neither are alternatives, which share one row
  named for the topic. `methodGroups` holds the same methods in the same order, those side by side with
  one `listHeading` under it. A course with a setup filter offers it; under an applied filter, a lesson
  with that dimension and no world on the choice is left out.
- **Method rows** lead with what the learner recognizes: a method on a boss's hand is named by its weapon and
  `where` ("Shadow · West wall", `methodName`), with the hand and the count after it.
- **Folded exercises.** A course with more than five exercises in several groups that mostly hold more than
  one (`foldsExercises`) has a row per group with its name and count, a plus when closed and a minus when
  open, with the open one's exercises under it. One is open at a time: the selected lesson's, until the
  learner opens another or closes it, which selects nothing. An exercise with no other in its group is
  listed itself, with nothing to open. Any smaller course lists them all.
- **The selected lesson** shows its teaching, with `about` under it as the goal; a lesson without
  `teaching` shows `about` alone. The goal of a method's whole-cycle lesson carries the method's count
  ("Goal (4:1)"). Up to four examples of the setup are listed by their full names; more go in two columns
  under the setup and their number, without the setup's name in front of each.
- **The first lesson shown** (`firstLesson`) is the `next` step when it is on the page, else the
  `startHere` lesson or the page's suggestion (the path's first step not yet attempted, else the
  whole fight; on a page with neither, the next step of a method already started, else the first step
  not yet attempted of the first method that has one). A new learner so starts on a method's first step,
  never its whole-cycle step. Alternatives are suggested only while none has been attempted: one is
  enough. Any lesson can be chosen.
- **Which course opens.** The general Lessons entries open Lessons home; Tutorial Mode's chooser,
  the in-fight launcher and the harness's `training` command open the loaded encounter's course; the
  rail's Lessons button opens the running lesson's course with it selected (restoring its paused
  example), and Results' Next opens its lesson from its start (`LessonSelection.fromStart`). The
  course is fixed for that visit, whatever an example loads meanwhile.
- **Docking.** Where the layout leaves room (`TRAINING_PANEL_WIDTH_PX`, `TRAINING_DOCK_MIN_SCENE_PX`),
  a course page docks beside the scene, and its example plays in the real game view.
- **Going elsewhere** while the chooser is open (another encounter, the lobby, a route) closes it, so
  its example, page and agreed leave never reach the next fight; the scene a lesson or its example
  loads keeps it. A start is a new session, whose strip opens clean (`sessionId`).

How the chooser fits the app's modals is in [Modal family](modal-family.md).

#### Selecting and launching

Selecting a lesson is never a launch. The surface reports a `LessonSelection` (`techId`, an example
`variation`, a setup `filter` and `fromStart`) through `onSelectLesson`, and App shows that lesson's
example on its held opening as a preview, or restores its paused example
([Paused examples](#paused-examples)). It does so only while nothing protected runs, and never in
Tutorial Mode, whose chooser browses over its own setup; otherwise selecting does nothing beyond the
chooser itself, which shows the lesson's authored text (`LessonStudy`). Deselecting ends the
chooser's example. Browsing stores nothing.

Everything that starts something is a `LessonLaunch` through the one `onLaunch`:

| Launch | From | Does |
|---|---|---|
| `example` | Play, Open paused example | Shows the example (`showExample`): `play` plays it at once; `resume` restores its paused frame held paused, `play` ignored. In the centered chooser a deliberate Play closes the chooser and the example plays under the floating rail; docked, it plays beside it. |
| `practice` | Guided, Drill, the floating rail's Guided and Drill on the chooser's example, the way back from offered practice (`back`) | `startTech` in that mode with the filter and the example shown, whose setup it plays, closing the chooser. |
| `tour` | A tour's start | Starts the tour; a tour's own start while it runs only resumes it. |

#### Leave protection

`useLessonLaunch` (`src/hooks/useLessonLaunch.ts`) owns every launch. App names the protected
activity (`protectedActivity`): a running tour, a running lesson that is not the chooser's own
example, or the player's own active fight ("your Yama fight"); Tutorial Mode is not protected. A
launch that would end it waits for one confirmation (`PendingLeave`: what ends, where the launch goes
and what it does there, such as "Drill", "Play example" or "Open paused example").
Cancel changes nothing; Confirm starts exactly that launch. A newer launch replaces the waiting one,
and a change of selection or closing the chooser drops it, so a confirmation never starts something
the learner has since moved away from.

#### Paused examples

`useTraining` keeps at most one `ExampleBookmark` per lesson for the running app session, never
stored: its `goalVersion`, world and committed transport frame. They are never progress and never
the practice path.

- **Kept** when an example that is paused or playing is replaced, ended (`end`, `endPreview`) or
  exited. An example only opened (nothing watched yet) or still being prepared leaves any kept one
  as it is.
- **Restored** when its lesson is selected (`pausedExampleFor` in `App.tsx`), unless the selection
  asks for its beginning (`fromStart`: Continue, Next, Start here), for another world, or under a
  filter that excludes the bookmark's world, which leaves the bookmark alone. Over a protected
  activity the chooser instead offers Open paused example, a launch that asks first.
- **Followed.** A restored example's bookmark tracks its frame and world while it is paused or
  playing; restoring does not retire it.
- **Retired** when any example of the lesson reaches its ending.
- **Dropped** when stale (another goal version; `bookmarkOf` checks), or when a restore settles on
  the held opening instead ([Watch in detail](#watch-in-detail)).

#### Linked exercises

A required check may name the lesson that practices its mechanic alone (`practicedIn`). The course
page adds no link for it: that lesson is its own row, and the learner practices it from there like
any other. A drill has no main path, so practicing one never replaces the stored practice path; a
linked step of a method records that method's path, as any deliberate start of it does. Coming back
to the step selects its row, which restores its paused example ([Paused examples](#paused-examples)).
A miss's practice offer opens the chooser on the offered lesson, the run kept until something is
started there, which then has [the way back](#purpose-topics-paths-and-practice-offers). Separate
practice (`practiceFor`) has no row, so its offer starts it in Watch instead, on the example it names if
it names one, with the same way back.

#### The lobby return

A chooser opened over the lobby with nothing training returns to the lobby when it closes, or when
its example is exited while it stays open (`chooserFromLobbyRef`), unless the learner deliberately
launched something from it: a launch, or a Play that closed the centered chooser, clears it. So does
an encounter the player enters themselves beside the docked chooser (a statue's setup, the encounter
picker). Opening [Explore](./encounters.md#lobby-and-encounter-library) in the lobby closes the chooser.

#### Search

`searchLessons` (`src/components/lessonSearch.ts`) is one pure function over the catalog's own
metadata: course titles, aliases and `startHere` terms, each topic's payoff and intro, method details,
lesson titles, aliases, goals and teaching, variation names and aliases, and setup choices. It never names an
encounter, and nothing in it launches: choosing a result selects it. Search covers every course from
Lessons home, or one with a course scope.

- **Subject and modifiers.** A query is a subject (an encounter, method, skill, weapon, mechanic or
  authored example) plus modifiers: `watch` or `example`, `guided`, `drill`, `step N`, `full cycle`,
  `whole fight`, `methods`, and a setup choice. A modifier only refines what the subject found: it
  never empties the result, and never gives a lesson a setup, a step or a whole fight it does not
  have. A named mode is preselected, never launched.
- **Matching.** Text is compared in lower case without accents, possessives or punctuation; a ratio
  stays one word ("4 : 1" is "4:1"). Every token must match a field of the candidate. A ratio or a
  number matches only exactly, and a ratio only in a name.
- **Order.** Whole words above word starts above substrings; then results that fit more of the
  modifiers (a named setup the lesson has, a named example world, the whole cycle when asked for);
  then names above lines above prose; then a lesson or method above a whole course;
  then course and page order. A method's whole-cycle step leads its row when the query asks to play
  (a mode, setup, cycle or step) and follows it otherwise.
- **What a method's own result opens.** Its first step ("Opens: ..."), or its whole-cycle step
  ("Whole cycle: ...", or "Opens: ..." where the title already says full or whole) when the query asks
  for the cycle, gives a ratio or names Drill (`methodOpens`).
- **Results.** A result names its course and lesson, a world only when the query names it uniquely,
  a filter only for a setup choice the lesson really has, and a mode. A ratio-shaped query with no
  playable match ("4:0") returns `notation`, the course searched or named, so the surface explains how a
  ratio reads. It never names a method for one. An `intro` that every match of several methods shares is
  said once, over them (`sharedIntro`).
- **A part of a lap.** A query that names a part by its word on the sign ("PULL") says so in the result, and
  choosing it holds the lesson's fresh example on that part's first study mark (`lapPart`), once. It never
  moves an example the learner has paused or played, and does nothing over a protected activity.

### Presenters

Each presenter reads the session's view or its example track and draws. None of them reaches
input, picking, audio, the camera or a recording.

| Presenter | Shows | Fed by | Drawn by |
|---|---|---|---|
| **Rail** | The lesson's title, mode switch, prompt, rhythm of the current cycle, notes and misses | `TrainingSessionView` through `stripModel.ts` | `components/TrainingStrip.tsx`, `CycleBar.tsx`, `Transport.tsx` |
| **Results** | One settled receipt: reason, tip, report, practice offers | `ResultReceipt` | `components/Results.tsx` |
| **Marked tiles** | The world's `markers`: its places with their labels, or a pack with the preset's own colors and labels | `lessonPlaceMarkers` in `useTraining.ts` | The player's tile-marker renderer |
| **Step markers** | One marked tile with an arrow over it, at a ground-click decision; at a click on a scenery object, the arrow alone over the object | `TrainingSessionView.stepMarks` and `objectMarks` through `src/hooks/trainingStepMarks.ts` | `src/render/ghost/stepMarks.ts`, `stepArrow.ts` |
| **Pointer** | The demonstration's visible mouse, in Watch and the preview | `pointerCues` in `pointer.ts`, resolved on screen by `src/hooks/trainingPointer.ts` | `components/TrainingPointer.tsx`, `pointerModel.ts` |
| **Ghost** | The example as a translucent second player beside the learner | `ExampleTrack` through `src/hooks/trainingGhost.ts` | `src/render/ghost/GhostActor.ts` |
| **Overhead lines** | A decision's line over the example's figure; a state label over the learner | `spokenLines` through `src/hooks/trainingSpeech.ts` | The overhead speech overlay |
| **Tick count** | The lesson's number in the player's Tick Counter, for a Tech with a `count` | `TrainingSessionView.count` through `tickCounterNumber` in `useTraining.ts` | The Tick Counter plugin: its infobox and its overhead number |

- **Marked tiles** are the only tile markers on screen while training runs, from a preview or any mode
  until it ends. `App.tsx` picks one source for the tile overlay (`tileOverlay`): a replay's recorded
  markers, else the lesson's, else the player's. A lesson's tiles and labels show whatever the player's
  Show markers and Show Labels settings are; the player's border width applies. With Marked tiles off,
  no static tile markers are drawn. The player's own markers and packs are hidden, never written, and return when
  training ends; until then the scene's menu offers no tile-marker entries and the Tile Markers plugin
  is read-only. Line markers are a separate plugin and are unaffected. The chooser with no example
  running shows the ordinary markers.
- **The rail** is placed in a free slot at an edge of the scene, measured from the interface's own
  painted boxes (`cueSlot.ts`, `useCueDock.ts`), so it stays out of the play area and off open
  panels ([On screen](../design/training-guidelines.md#on-screen)). It carries the way back to
  lesson choice, restart, exit, the Watch, Guided and Drill switch, Results, and the help toggles
  that apply to the current mode (`helpOrder`).
- **Guided targets.** A hold whose next required input clicks a control a hold can point out carries
  it as `HoldView.target` (`guidedTarget` in `sessionView.ts`): a prayer, from a protection, offensive or
  independent prayer action, or an attack style, from an attack-style click, by its name and icon on the
  weapon the learner wears on the tell (`BeatInput.style`). The rail names the next real control, never a
  second way to press it: "Click the Prayer tab." with the tab's icon until the prayer book is on screen,
  then "Click <prayer>." with the prayer's icon; for a style the same with the Combat tab and its button. App passes the strip `openTab`, the game tab on screen
  now (none while the panel is closed), read from the tab store only while Guided runs.
- **Step markers** show on every tell of the run in Watch, a preview, a Drill and Review, and only
  on the held tell while Guided holds. A mark shows from its tell tick through its read tick
  (`stepMarkShown`). Review adds an outline on the tile the learner stood on at the read tick. In
  a Drill they are a separate toggle (`drillStepMarkers`) that makes the unit assisted.
- **Object markers** (`objectMarks`) are the step markers of a decision that clicks a scenery
  object (`locInteraction`): the same toggles, modes and tells, and the same arrow, standing over
  the centre of the object's footprint. They have no floor tile and no Review outline, and show
  from the tell through the tick the click lands (`readTick` is `tellTick + 1`). The session names
  the object by its key; the adapter finds its footprint in the encounter's declared objects
  (`EncounterDescriptor.locInteractions`) and draws nothing for a key the encounter does not declare.
  A Take's marker is an object marker on a 1x1 footprint: the session keeps the tile the pile lay
  on on the tell (`ObjectMarkView.groundItem`), so Review shows it there after the pile is gone.
- **The pointer** names a semantic target for each input (`PointerTarget`), resolved to a point on
  screen every frame. It illustrates and never clicks. A click on a scenery object is
  `{ kind: 'object', key }`, resolved to the centre of the object's own footprint, not the tile it
  is used from; an object the displayed encounter does not declare has no point.
- **The ghost** is one presentation-only actor slot (`GhostActorInput`), described from the
  renderer's side in [Rendering](rendering.md). It is drawn when its toggle is on in a Drill, in
  Guided or in Review, and never in Watch, where the learner's own character is the demonstrator.
  It hides while the example is not comparable, and once the shown tick is past its last frame or
  the alignment's `through` (`exampleOver`): it is never left standing on a last frame. A per-sample
  `reference` (`ExampleTrack.reference`) is the exception to the first: the body goes on playing the
  example on its ordinary alignment, labeled `Ghost: example only`, as its body alone (no lines,
  footprints or click crosses: `GhostActorInput.clickCrosses`). The rail says why under "Example
  only." (`referenceNote`, timed by the session as a note is, behind a miss, a note or a hold),
  and so does the Visual aids page (`syncNote`). Review keeps each frame's presentation
  (matching, reference or hidden) as it was shown live.
- **Overhead lines.** The ghost says each decision's line; in Watch and its preview the
  demonstrator says the same lines. The learner's own character says one thing,
  `GUIDED_PAUSE_SPEECH`, while Guided holds. None of it is a chat entry.
- **Tick count.** A Tech's `count` (`TickCount`) names the sample a count starts on (`starts`) and
  its last number (`length`). The session asks `starts` once per committed sample, from the one the
  lesson is set up on, and keeps the running count with each captured frame. So a pause, step or
  scrub shows the number of the frame displayed, and Guided and a drill count the learner's own fight,
  still while Guided holds, however far it has drifted from the example. The number is the tick a click
  is made during: the sample that shows the start is 1, and a click on 4 lands on the next.
  Nothing of training's draws it over the player, and only a lesson with a `beat` draws it in the rail
  (`CountBar`). While the lesson keeps a count, the player's Tick Counter plugin shows
  it in place of its own cycle, wherever the player has that plugin, in their font, colors and position;
  with the plugin off nothing shows, and training never writes its settings. The plugin's cycle length
  and reset key do not reach the number (`tickCounterNumber` in `src/util/tickColor.ts`); the key still
  restarts Visual Ticks. Before the first start, past the last number and between attempts there is no
  number: the infobox keeps its place with a dash, so the boxes beside it do not move, and the overhead
  form draws nothing. The plugin's own cycle is back on a paused lesson's results, once the fight is
  handed back, on exit, and in a lesson without a count. It is the player's own plugin, not a visual
  aid, so it never marks a drill as assisted.
- **Motion.** The rhythm bar's glide, the pointer and the step arrow animate whatever the system's
  reduced-motion setting says, because they carry the lesson's timing
  ([On screen](../design/training-guidelines.md#on-screen)).

### Tutorial Mode and a lesson

Learn, on the encounter picker or an encounter's setup card, enters **Tutorial Mode** (shown to
the learner as Lesson setup, left with Exit lesson setup; `startTutorialMode` in `src/App.tsx`). It is offered for an encounter that has lessons
(`hasTrainingForEncounter`). Tutorial Mode is free practice, not a session: it loads the encounter
in a tutorial setup that is never saved, holds the run paused with Infinite Health, and opens the
chooser on that encounter's lessons. Nothing is judged and no Tech is running.

Starting a lesson from there ends Tutorial Mode first and then claims the run, so the session
finds the ordinary setup to capture. The setup itself is described in
[Encounter configurer](encounter-configurer.md).

### Development-only tools

These exist only in development builds (`import.meta.env.DEV`).

- **Recording a take.** With `?trainingAuthoring=1` the rail offers a Recorder page
  (`components/TrainingAuthoring.tsx`), and the console handle `__trainingAuthoring` drives the
  same recorder. `TakeRecorder` in `authoring.ts` keeps each input as it reaches the engine;
  `authorTake` extracts the first cycle of each section, reports any later cycle that differs, and
  certifies the take through the same driver and judge as any example. The guide has the steps.
- **Render-only previews in the app.** `?stepMarksDebug=dx,dy`, `?trainingCueDebug` and
  `?guidedHoldDebug` (`src/App.tsx`) present a marker, a lesson's cue tiles or a hold's overhead
  line in the real scene without advancing a fight.
- **The UI harness.** `trainingStrip`, `trainingCatalog`, `trainingPointer` and `stepMarks`
  preview the rail, chooser, pointer and step markers in named states
  ([UI harness](../testing/ui-harness.md)).

## Certification

`src/training/__tests__/` runs every discovered Tech, and the framework's own fixture Techs, on
the real engine through the same driver and judge the app uses.

| Suite | What it proves | What it does not |
|---|---|---|
| **Catalog** (`catalog.test.ts`, `validateCatalog`) | Every Tech file is a valid `tech()` export with a unique id, a registered encounter kind, evidence paths and headings that exist, valid `buildsOn` and `practicedIn`, every world's attempt bounded by `MAX_TECH_TICKS`, what each `trainingMenu` names real for its encounter kind and every `setup` one of its filter's choices; and, in the test alone (`missingTeaching`), a `focus` in every world of every shipped lesson | That the evidence supports the claim, or that the words are right: that is review |
| **Contract** (`contract.test.ts`), for each world | The example passes its own goal within its bound, reads no `Math.random` and is never reminded of anything; each decision's target is clickable on its tell; the run is the same tick for tick from a dirty engine as from a plain one | That the simulator matches the game |
| **Controls** (`*.controls.ts`, run by the contract) | Each named take gets the verdict it declares, and at least one fails, so the goal judges something. A `guidedAnswer` control pins what Guided does with one click on one tell | Cases no control names |
| **Tips** (the contract, per tip) | The lesson played with the tip's decisions answered by the rule alone (`tipPerformer`) comes out clean, in every world | That the wording says no more than the rule |
| **Displaced learner** (`displacedContract.ts`) | For a learner walked off to other tiles before each ground-click decision, exactly one of held and marked, said, or quiet happens, and the checks the aim names do not then go against them | Every tile a learner could stand on (it plays a spread of them), or checks the aim does not name |
| **Copy** (`copy.test.ts`) | American spelling, only characters the game fonts have, and miss reasons of at most thirty words, for every shipped Tech and every string the training code can say | Whether the words are the right ones |

**Item stats.** An engine without the game's item stats fights with every equipment bonus at zero.
The contract therefore runs twice: once without them, always, and once on the pinned cache that
`npm run setup` fetches, when it is present. A Tech whose take depends on gear numbers declares
`reliesOnItemStats` in its baseline and is certified only on the cache. A Tech that does not
declare it must pass both runs.

**What public CI runs.** `.github/workflows/ci.yml` runs `npm test` without `npm run setup`, so
tests that need the cache skip there. In public CI a Tech that declares `reliesOnItemStats` is
therefore not certified at all, and every other Tech is certified without item stats only. The run
on the cache is a local one; `SCIM_REQUIRE_SETUP=1` turns a missing cache into a failure.

**The displaced-learner contract** is played through the session and read from what the scene is
handed to draw; what goes against the learner is read from the real judge (`displaced.ts`). Each
lesson that asks for a ground click has one file under `__tests__/displaced/`.
`displacedLearner.test.ts` fails when one is missing or when such a lesson has no aim, and
`displacedCertificate.test.ts` checks the contract itself on lessons that are wrong on purpose.

**Fixtures.** The framework's own test Techs live in `__tests__/fixtures/`, outside the catalog,
and are certified by the same contract. They include a second encounter and the lobby, so the
generic driver, judge and baseline are certified on more than one fight.

**The transcript driver** is an audit aid, not a certificate:
`npx vitest run --config scripts/training-transcripts.vitest.config.ts` plays every shipped
lesson in each mode in the test host and writes, tick by tick, what the learner is shown, with a
summary, to the folder it prints. It is kept out of `npm test`
([Checking a lesson](../design/training-guidelines.md#checking-a-lesson)).

Every validation error has one shape (`trainingMessage` in `tech.ts`): the Tech, where, what was
expected and what to inspect. A passing take shows what the simulator does under one seed. It is
not evidence of a game rule: lessons cite committed facts, and the
[evidence standard](../../CONTRIBUTING.md#the-evidence-standard) applies.

## Extending

The step-by-step path, with examples, is
[the training Tech guide](../../.agents/skills/training-tech/SKILL.md). This section says only
what each kind of change touches.

- **A lesson for an encounter that has a binding** is two files: `<name>.tech.ts` and
  `<name>.controls.ts`. A lesson that asks for a ground click adds a third, its file under
  `__tests__/displaced/`. A file named `<name>.draft.ts` is outside the catalog and the contract.
- **A binding for an encounter that has none** is `content/<encounter>/binding.ts`, exporting
  typed helpers in the encounter's own terms: situations built from encounter defaults, signals
  and opportunities, goals that read the encounter's resolution facts, and, where lessons need
  them, guidance, comparability, spawn kinds and tips. Its situations carry the course's
  `trainingMenu` ([Teaching, search words and the course menu](#teaching-search-words-and-the-course-menu)).
  The Yama binding and the fixture bindings under `__tests__/fixtures/` are the worked examples; the
  Great Olm binding is the one with methods, cycle studies and a setup filter.

**What the framework expects of an encounter.**

- It is a registered encounter kind whose run can be reset from a run configuration, with every
  seed it rolls in its seed payload, so a baseline can pin them all.
- It emits events, or exposes state, for the facts lessons judge. Where a fact is missing, the
  encounter adds a neutral resolution fact at the branch that decides it, with its own tests.
- It never imports `src/training/`, and its behavior is never changed to make a lesson pass.

## Known limits

- **One mechanic per aim.** An aim judges its click against one mechanic, left alone. Where two
  mechanics overlap in the learner's fight, a click asked for one can walk them into the other,
  and nothing weighs them together.
- **A tell of the learner's own is asked only inside an open cycle.** The Yama binding asks a wave
  that reaches a displaced learner early on the learner's own clock (`ownWaveAim` in
  `content/yama/waveAnswers.ts`). A wave that arrives before the cycle opens cannot be asked, and
  it is not asked on a tell where the example makes a ground click of its own, since a tell asks
  one thing. Where no single plain click within reach passes both arms of a wave, Guided says so
  before the wave lands and does not hold.
- **A marker is a plain click.** A marker says "click here" and nothing about a key. Where only a
  Ctrl-click answers, Guided says so and does not hold. A run-orb click is set aside from an aimed
  hold, and the marker is resolved again if the learner clicks the orb during the hold.
- **Entry has no shipped consumer.** `Entry`, and finding the rhythm again after a miss, are
  implemented and covered only by the framework's own tests.
- **Launch is by encounter kind.** A lesson starts on the engine the app has mounted for its
  encounter kind. A situation whose constructor options differ from that engine's is refused, and
  a variation cannot change them.
- **The rhythm bar shows the picked world.** It draws its decision cells from the picked world's
  example (`CycleView.beats`), so where worlds mark decisions on different offsets the bar can
  show which world was picked before the fight does.

## File map

`src/training/`

| File | Holds |
|---|---|
| `model.ts` | Every type of the Tech model |
| `tech.ts` | `tech()` validation, the author helpers (`beforeOffset`, `decision`, `walkTo`, `protect`, `clickSpawned`, `clickObject`, checkpoint helpers), variations, `resolvedTeaching`, `caseTell`, `watchOpensOn`, `eligibleVariations`, `launchWorlds` |
| `catalog.ts` | Discovery by glob, `validateCatalog` (with the menu and setup checks), `missingTeaching`, `MAX_TECH_TICKS` |
| `lessonLaunch.ts` | The Lessons surface's contract with the app: `LessonLaunch`, `LessonSelection`, `LessonReturn`, `ExampleBookmark`, `PendingLeave` |
| `driver.ts` | `TrainingDriver` (baseline and seek), `sampleOf`, performers, `runAttempt`, input resolution |
| `judge.ts` | `TechJudge`, cycle reports, open-ended practice |
| `performance.ts` | The pre-roll, `ActorFrame`, `PerformanceCache` |
| `session.ts` | `TrainingSession`: the modes, timers, receipts |
| `sessionView.ts` | `TrainingSessionView` and everything a presenter reads; chooser listings |
| `host.ts` | `TrainingHost`, the learner input policy, host events |
| `guided.ts` | `resolveTell`, `applicableBeat`, `respond`: what a tell asks and how an answer is taken |
| `groundClick.ts` | Projecting a ground click, or no input, as the game moves the player |
| `stepMarks.ts` | Choosing the step marker's tile |
| `track.ts`, `pointer.ts` | `ExampleTrack` and its alignment; pointer cues and which overhead lines are said |
| `reading.ts`, `spoken.ts`, `tips.ts` | The reading rule, the one-at-a-time line channel, tip lookup and text limits |
| `progress.ts`, `help.ts` | Stored progress, the latest result and the practice path; help toggles |
| `controls.ts` | Named controls and Guided-answer checks (tests only) |
| `authoring.ts` | Recording a take by playing (development builds) |
| `sample.ts`, `canonicalJson.ts` | Retaining a sample; stable JSON for keys and comparisons |
| `components/` | `TrainingStrip` (the rail), `Results`, `CycleBar` (and a lesson's `CountBar`), `Transport`, `TrainingPointer`, `TrainingAuthoring`, and their models (`stripModel.ts`, `pointerModel.ts`, `cueSlot.ts`, `useCueDock.ts`) |
| `content/yama/` | The Yama binding (`binding.ts`), ten lessons with their controls, the learner path and burst drill factories (`learnerPath.ts`, `burstDrill.ts`), and the wave and Shadow Crash aims (`waveAnswers.ts`, `crashAnswers.ts`) |
| `content/bandos/`, `content/great-olm/`, `content/zulrah/` | The other encounters' bindings and lessons; the Great Olm's have methods, cycle studies and the wall filter, and Graardor's look the fight ahead (`fightAhead.ts`) |

Outside `src/training/`

| File | Holds |
|---|---|
| `src/hooks/useTraining.ts` | The one session, starting and ending, paused examples, the way back from offered practice, the presenters' inputs; `practiceLinksOf`, `coursePractice` |
| `src/hooks/useLessonLaunch.ts` | Leave protection for every Lessons launch |
| `src/hooks/trainingHost.ts` | `AppTrainingHost` and `TrainingRunSeam` |
| `src/hooks/trainingGhost.ts`, `trainingPointer.ts`, `trainingSpeech.ts`, `trainingStepMarks.ts` | Adapters from the session to each presenter |
| `src/hooks/useSimulationWiring.ts` | The seam's implementation over the live loop |
| `src/render/ghost/` | The ghost actor, its sampling and annotations, the step markers and arrow |
| `src/components/TutorialPickerModal.tsx`, `trainingCourses.ts` | The chooser and the fights it lists; `trainingIndex`, `nextStep`, `lastMiss`, `practicePathOf` |
| `src/components/LessonCourse.tsx`, `LessonStudy.tsx` | A course page (`coursePlan`, `foldsExercises`, `firstLesson`) and the selected lesson's example pane |
| `src/components/lessonSearch.ts` | `searchLessons` |
| `src/App.tsx` | The Lessons wiring: `showExample`, `pausedExampleFor`, `protectedActivity` and the lobby return |

Tests worth knowing, under `src/training/__tests__/`

| File | Holds |
|---|---|
| `catalog.test.ts`, `contract.test.ts`, `copy.test.ts`, `dependencies.test.ts` | The suites every lesson passes |
| `displaced.ts`, `displacedContract.ts`, `displaced/`, `displacedLearner.test.ts`, `displacedCertificate.test.ts` | The displaced-learner contract |
| `fixtures/`, `lessonFixtures.ts`, `sessionFixtures.ts` | The framework's own test Techs and bindings, and a session on them |
| `testEngine.ts`, `fakeHost.ts` | A real engine for a Tech, and a headless host |
| `session.test.ts`, `guided.test.ts`, `judge.test.ts`, `driver.test.ts` | The framework's own behavior |
| `transcripts/` | The transcript driver |

Encounter-specific proofs sit with the content, in `src/training/content/yama/__tests__/`.
