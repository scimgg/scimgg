# Training guidelines

What we have learned about making training that actually helps a player. Read this before adding or
changing a lesson, lesson text, or any training surface.

This file holds principles and the reason for each. It is not a specification:
[`docs/architecture/training.md`](../architecture/training.md) says how training works today, and the
[training Tech guide](../../.agents/skills/training-tech/SKILL.md) says how to add a lesson.

These are defaults, not laws. Each one is right most of the time, and each gives its reason so you can
tell when it is not. When following a guideline would make a lesson worse for the learner it is for,
the learner wins: do what helps them, and say why in the change.

Every guideline below came from a real lesson or from real feedback. Add one only when it has been
learned the same way, and remove one when it stops being true. Do not add rules that are still open
questions.

## What training is for

- **Teach in the real fight where you can.** A lesson that runs the simulator's own encounter
  practices what the learner will actually meet. Isolating part of a fight is fine as long as what
  remains behaves as it does in the whole.
- **Ship a lesson only when it is complete and genuinely helps.** A thin lesson that exists to fill a
  list or show that lessons are possible is worse than none: it spends the learner's trust. An
  encounter with no lessons is fine.
- **Nothing unnecessary.** Every sentence, control and step has to earn its place. If removing it
  loses nothing a learner needs, remove it. Simple isn't empty, though: a learner still needs the reason
  and the first action, and cutting those was as unhelpful as the wall of text it replaced.
- **A separate lesson earns its place** by adding a decision, a real change in what is judged, or a
  shorter way to practice something hard. A nearly complete lap of a method isn't an exercise: it asks
  for the whole method again under another name.
- **Teach the decision, not the notation.** Say what to notice, what to do and why it works. A name like
  3:0 is a label for something the learner already understands, so its one-line meaning comes with it.
- **Keep it light, and let the learner choose.** A learner can start anywhere and leave at any time.
  Prefer a suggestion ("start here") to a requirement. Be wary of anything that makes a learner prove
  themselves before moving on, or decides for them: mastery levels, streaks, "N in a row", gates,
  locks, a required order, forced defaults. These tend to turn practice into a chore. This is a
  default, not a ban: if one of them would clearly help a learner, it can earn its place, as long as
  it stays optional and easy to ignore.

## Tell the truth

- **A lesson teaches what the simulator does.** Every mechanical claim a learner acts on follows the
  [evidence standard](../../CONTRIBUTING.md#the-evidence-standard).
- **Prove an exact rule before you write it.** A rule that states a timing, a distance or a tile
  (when to click, how far, which tile) needs a test against the engine that tries it across the cases
  the fight produces. A rule that reads well can be wrong by a tick: one early lesson told learners
  to move a tick too late, and nobody had checked it. Advice about judgment ("go by what you see, not
  by counting") cannot be proven this way; word it as advice, not as a rule.
- **Say only what the test proves, with its limits.** If the rule holds only from one tile, the
  sentence says where to stand.
- **Shorter must still be true.** Cutting words is where a correct line most easily becomes a false one.
  Check a shortened line against the example again, and keep the longer one if only it is right.
- **A demonstration passes its own goal** on the same engine the app plays.
- **A study mark points at what really happens.** A cycle study's marks are what a learner seeks to
  and reads beside the example: a mark a tick off teaches the wrong tick. Give a moment one mark, and
  show where the pattern starts over as a repeat, not as one more thing to count. Add one only with an engine
  test that seeks each mark and finds the action it names there.
- **Name what only a person can check.** How something looks in a live fight cannot be settled from
  code. List it for someone to look at rather than asserting it.

## Words

- **Use the words players use.** Name mechanics as the game and the OSRS Wiki name them (Shadow
  Crash, void flares, skipping a shadow wave, melee range), and name a method as the community does,
  not as the code does. A learner knows nothing about the implementation.
- **Say why before how.** A method lesson first tells the learner what problem the method solves and
  when to use it, before the example moves. Our first method lessons went straight to the steps, and
  the feedback was that they never said why anyone would play that way.
- **Do not explain the fight in a method lesson.** Its learner already raids: they know the monsters,
  the attacks, which prayer blocks what and how fast their weapon is. Say only what the method gets
  them, when to use it, and the timing or clicks they would not guess. Our first Verzik rewrite
  explained what the Nylocas are, and players found it talking down to them.
- **A title says what the learner will do** ("Make Olm turn"). Lists show titles without their
  descriptions, so one that leans on the fight's own terms or a method's name means nothing to whoever
  needs the lesson. The community's name for the method goes beside the method and in the search
  aliases, where players who know it will find it.
- **Words from the implementation never reach the learner.** If a term exists only in our code or
  our docs, it does not belong in a lesson, a prompt or a result.
- **Name a tile for what it is for.** A floor label says what the tile is or what the player does there
  ("Turn Olm"), and every line that names the tile uses the same words. A letter, a number or a pack's
  nickname is a code to memorize, and teaches nothing by being on the floor.
- **One word for one idea, and one idea for one word.** A thing keeps the name its control carries: if
  the button says Exit, the text says Exit. A word that means two things is as confusing: "turn" was
  both a tile and something Olm did.
- **Identify a thing before asking for a click on it.** The first time, say which one it is ("Olm's right
  claw"): a learner cannot find a target by a name they have just met. The wrong-target message says
  what to click instead.
- **Name an action by what the learner does,** not by what the game calls the click. "Take the
  anglerfish" told learners to do the one thing that fails the lesson, which is to pick it up.
- **A number stays only if it changes what the learner does.** "Move two tiles" and "wait for two swings"
  stay. Totals, tick counts and running tallies go: they read as things to memorize.
- **Count from what the learner can see:** the cue in front of them, on the tile where they stand, never a
  cycle that began before the clip. "The third swing" was the second one on that tile, and readers
  waited for a swing that never came.
- **The learner's names for the feature.** The area is **Lessons** (the Menu item, the launcher and
  the chooser, whose home lists **Simulator tours** and **Boss lessons**). A fight's **Learn** opens
  **Lesson setup**. A running lesson is a **lesson**, left with **Exit lesson**; the simulator's
  walkthroughs are **tours**. "Training", "Train" and "Tutorial Mode" are names in our code and
  docs: they do not reach the learner.
- **Short, plain sentences in American English.** Game names (prayers, spells, items, stats) are
  spelled as the game spells them. Do not use the ellipsis character: the game fonts draw it wrongly.
- **Give each example one thing to notice and what to do about it.** Explain the starting state or the
  outcome only when it changes what the learner understands. Asking for more lines than that made
  every lesson a wall of text that said the same thing several ways.
- **A world says only what differs.** Give a variation its own teaching only where its start or its
  result reads differently. A copy of the lesson's lines drifts from them the first time either is
  edited.
- **Give a lesson the words a learner searches by.** Learners search by the names players use: a
  ratio, a weapon, a common name for the method or for one form of the mechanic. Put those in
  `aliases`, on the lesson and on a world a learner would name.
- **Help a newcomer find the start.** A course with methods says what each is for and what it is
  played with, and names the lesson a beginner starts with (`startHere`). It lists only what it
  teaches: explaining methods with no lesson behind them gave newcomers more to read and nothing to do.

## Reading

- **Show the least a learner needs at that moment.** When a menu opens, a newcomer should find it
  obvious what to read first and what to press. The rest can be titles, with detail on request. A
  list where every row carries a sentence reads as a wall of text, however well it is organized.
- **Show it, don't describe it.** The pointer, arrows, icons and pauses teach faster than a sentence.
  Don't write what the example is about to show.
- **Text stays long enough to be read.** A line that cannot stay up for the time it takes to read is
  usually better not shown. A new line generally waits its turn rather than replacing one that is
  still being read, unless it matters more right now: why the learner just missed outranks a piece
  of advice.
- **Keep the fight at its real speed.** OSRS runs on ticks, and timing learned at another speed is
  likely to be wrong at the real one. To give a learner time, prefer pausing at a decision, with the
  fight moving at its real rate in between, over slowing everything down.

## Coaching and judging

- **Coaching agrees with judging.** A prompt asks for what this learner's fight needs now, not for
  what the example did at this point. If the fight has drifted from the example, the prompt follows
  the fight.
- **Judge what the lesson teaches.** If several moves work, take them all, in Guided and in a
  Drill. Mark one good answer from where the learner stands. A learner who finds another has
  done the step: carry on from there. Let the fight decide what works, not a list of tiles or
  the clicks the example made. Ask for an exact spot or tick only when getting that spot or
  tick right is the skill, and say so up front.
- **Following the guidance must be enough.** A learner who does exactly what Guided asks, and nothing
  else, performs the skill the lesson is named for and passes. If a click the skill needs is never
  asked for, the lesson does not teach the skill.
- **Guided never stops guiding.** A mistake becomes a note and the lesson carries on. A step that
  cannot apply is skipped with a reason.
- **Fail only on what the lesson is about.** Things worth doing but not essential to the skill are
  reminders: advice that does not fail a run. Advice is said when it becomes relevant, not repeated
  until it is noise.
- **A miss says why, in words, when it happens, and what to do next,** and stays long enough to read. It
  claims only what the check saw: a check that saw a missing swing cannot say the learner left early,
  and a wrong cause sends them to fix the wrong thing.
- **After a miss, offer the fix, not the next lesson.** Moving on is what a clean result is for.
- **Practice every real form of a mechanic.** When the fight produces a mechanic in several forms,
  the learner should meet each of them, and only forms the fight really produces. Variety helps a
  skill stick, but someone still learning the basic move may need the same case again: do not take
  that away from them.
- **Practice starts from what the example showed.** Guided and Drill use the same setup as the example
  (the same wall, seen from the same side), so the learner copies what they just saw. Mixing setups is
  the learner's choice. What the fight does on that setup still varies.
- **Never give away the form before the fight shows it.** A learner who is told which form is coming
  practices remembering, not reading. Nothing said in Guided or a Drill before the tell may tell the
  forms apart: the lesson's title, its own teaching, its search words and its marked tiles hold for
  every world. What one form shows belongs to that world's own teaching, which Watch, which names its
  world, says.
- **Filter only by what the learner chose.** A course may let the learner pick their setup (which
  wall the boss is on), so practice matches their raid. That choice is an arrangement, never the
  outcome the lesson teaches them to read, and a lesson with nothing on the chosen setup is left out
  rather than replaced by another.

## Different levels

- **One lesson serves different levels through how much help it gives,** from watching, to playing
  with pauses, to playing at full speed. Prefer that to asking the learner to pick a difficulty.
- **A fight serves different levels through how much is going on at once:** one mechanic alone,
  mechanics layered, the whole fight. A learner who struggles with the layered version needs
  somewhere to practice the one mechanic alone.
- **Advanced lessons are for players who already know the fight.** A named method or an efficient
  cycle can assume the basics and skip what a first lesson explains. Our method lessons once explained
  the fight, prayers and weapon speeds to people who already raid, and the feedback was that they said
  things that were too obvious. Say only what this method changes. Knowing a boss does not mean knowing
  one route's vocabulary, so a term is still explained or shown the first time. Say who a lesson is for
  through where it sits, not by locking it.
- **Start with the first step, and with the case the lesson is named for.** A course that opens on step
  2, or a lesson about a missed spell whose example hits, teaches the wrong thing first.

## On screen

- **Training panels stay out of the way.** While the fight runs they do not cover the center of the
  play area and do not sit over or under an open panel. Cues that belong in the world (a marked tile,
  a line over the character) go where the learner is looking, and must not hide what they need to
  see.
- **Teach the how in the example, where the learner is looking.** The lesson page only introduces the
  technique: what it is, why and when, and the goal. The example's lines and markers show how, with
  the count in the player's own Tick Counter, and Guided's prompts and tips say what to do now and how
  to fix it. Our pages once explained the steps with text and diagrams, and learners had to remember
  them by the time the fight moved.
- **Do not draw over the player what one of their plugins already shows.** The space over the head is
  for the line being said. We once stood a tick number there as well, and it was not worth the room.
- **Clicks in the game never dismiss or rearrange training.** That includes right-clicks.
- **It is always obvious how to exit, change mode and change lesson.**
- **Say what a button will do before the learner presses it,** and keep a scoring rule beside the thing it
  affects. A rule read anywhere else is forgotten by the time it matters.
- **Graphics in the world look as if they belong in OSRS.** Judge them in the real scene, at the
  learner's camera, never in a test page or a sketch.
- **Motion that carries the instruction keeps animating,** whatever the system's reduced-motion
  setting: a pointer that does not travel or a step arrow that does not move no longer shows what to
  do, and many players have that setting off for unrelated reasons. Keep such motion small and
  purposeful, and do not add motion that only decorates.
- **Training is part of the app's family.** It follows the Frame Rule and palette in
  [`DESIGN.md`](../../DESIGN.md).
- **Design for the content that exists.** Add search, indexes and other navigation aids when the
  content needs them, shown with stand-in content at that size, and not before.

## Keeping lessons cheap to add

- **Adding a lesson means adding its files.** Tests check policy, not an inventory of lessons, so a
  new lesson never breaks a list somewhere else.
- **Generic training code never names a boss.** What is specific to a fight lives with that fight's
  content.

## Checking a lesson

- **Read it as a learner.** `npx vitest run --config scripts/training-transcripts.vitest.config.ts`
  plays every lesson in every mode and writes, tick by tick, what the learner is shown, to the folder
  it prints. Read the transcript for a lesson you changed: look for a decision with nothing shown, a line replaced before
  it could be read, a prompt that names no control or place, advice that repeats, and a run where
  following the guidance still earns a miss.
- **Read each world's teaching beside its example.** What it says should describe what that world's
  example does, and the lesson's own lines should hold for every world.
- **Read only what a learner sees before pressing Play,** as someone who has never fought the boss, and
  write down the first word you would have to look up. That word is the next thing to fix.
- **Get fresh eyes.** Whoever built a surface stops seeing it. A review by someone who did not build
  it finds what the builder cannot.
- **Check every layout** the app supports, and look at the real fight before calling it done.
