import { controls } from '../../controls';
import { exampleTake } from '../../driver';
import doorAltarLap from './door-altar-lap.tech';
import { LAP, LAP_TICKS, STOPS } from './doorAltar';
import { ALTAR, added, changed, DOOR, EAT, floor, lateOpening, moveOf, shotOf, take } from './lapControls';

/** Graardor appears on tick 10; offsets count from there. */
const own = exampleTake(doorAltarLap).lap;
const at = (offset: number) => 10 + offset;
const lap = (inputs: Parameters<typeof take>[1]) => take('lap', inputs);
const fails = (evidence: string, offset: number) =>
  ({ sectionId: 'lap', evidence, kind: 'outcome', tick: at(offset) }) as const;
/** Two columns west of the second A tile. */
const BESIDE = [STOPS[2].tile[0] - 2, STOPS[2].tile[1]] as const;
/** The last tick before the shot after step `index`'s. */
const arrivalBy = (index: number) => shotOf(index) + 3;

export default controls(doorAltarLap, [
  { name: 'idle', take: {}, failsOn: fails('opening shot', shotOf(0)) },
  { name: 'shoots a tick late', take: lap(lateOpening(own)), failsOn: fails('opening shot', shotOf(0)) },
  {
    name: 'clicks the floor in front of the altar instead',
    take: lap(changed(own, moveOf(0), floor(STOPS[3].tile))),
    failsOn: fails('altar crossing', moveOf(0)),
  },
  {
    name: 'clicks the door at the start',
    take: lap(changed(own, moveOf(0), DOOR)),
    failsOn: fails('altar crossing', moveOf(0)),
  },
  {
    name: 'eats while running under him',
    take: lap(added(own, moveOf(0) + 1, EAT)),
    failsOn: fails('altar crossing', moveOf(0) + 1),
  },
  {
    name: 'does not shoot from the first A tile',
    take: lap(changed(own, shotOf(1), null, 'shot')),
    failsOn: fails(STOPS[1].shot, shotOf(1)),
  },
  {
    // Case A: the turnaround shot skipped.
    name: 'does not shoot from Shoot-Door',
    take: lap(changed(own, shotOf(3), null, 'shot')),
    failsOn: fails(STOPS[3].shot, shotOf(3)),
  },
  {
    name: 'clicks the altar at the turnaround',
    take: lap(changed(own, moveOf(3), ALTAR)),
    failsOn: fails('door crossing', moveOf(3)),
  },
  {
    // The door's route leaves the row at the second A tile (open question 2): the shot leaves on time all the same.
    name: 'clicks the door again from the first D tile',
    take: lap(changed(own, moveOf(4), DOOR)),
    passes: true,
  },
  {
    name: 'clicks a D tile on the way up',
    take: lap(changed(own, moveOf(1), floor(STOPS[4].tile))),
    // Back into his reach as he is ready again.
    failsOn: { sectionId: 'lap', evidence: "Graardor's attack", kind: 'hazard', tick: at(shotOf(2)) },
  },
  {
    name: 'heads back two ticks late',
    take: lap(own.map((each) => (each.beforeOffset === moveOf(5) ? { ...each, beforeOffset: moveOf(5) + 2 } : each))),
    // Still beside him as he is ready again: he swings before the late arrival is judged.
    failsOn: { sectionId: 'lap', evidence: "Graardor's attack", kind: 'hazard', tick: at(arrivalBy(5)) },
  },
  {
    // The run passes the second D tile on the tick before its shot, and the shot stops it there.
    name: 'heads for Shoot-Altar early, from the first D tile',
    take: lap(changed(own, moveOf(4), floor(STOPS[0].tile))),
    passes: true,
  },
  {
    name: 'does not shoot the next lap',
    take: lap(changed(own, LAP_TICKS + 1, null, 'shot')),
    failsOn: fails("next lap's first shot", LAP_TICKS + 1),
  },
  {
    name: 'heads back a tick late, still there before the shot',
    take: lap(own.map((each) => (each.beforeOffset === moveOf(5) ? { ...each, beforeOffset: moveOf(5) + 1 } : each))),
    passes: true,
  },
  {
    // The clean lap of the encounter's own tests: the altar from both A tiles too.
    name: 'clicks the altar all the way up',
    take: lap(changed(changed(own, moveOf(1), ALTAR), moveOf(2), ALTAR)),
    passes: true,
  },
  {
    // Two columns off the row on the first run between shots, then back to it.
    name: 'shoots from beside the row',
    take: lap(changed(own, moveOf(1), floor(BESIDE))),
    passes: true,
  },
  {
    name: 'Guided takes a tile beside the row',
    take: exampleTake(doorAltarLap),
    guidedAnswer: { sectionId: 'lap', offset: moveOf(1), click: floor(BESIDE), expect: 'accepted' },
  },
  { name: 'clicks the altar from the first A tile only', take: lap(changed(own, moveOf(1), ALTAR)), passes: true },
  {
    // The shot stops the run on the second A tile.
    name: 'clicks further up the row from the first A tile',
    take: lap(changed(own, moveOf(1), floor([STOPS[2].tile[0], STOPS[2].tile[1] + 2]))),
    passes: true,
  },
  ...[1, 2].map((index) => ({
    name: `Guided takes the altar in place of the floor from the ${index === 1 ? 'first' : 'second'} A tile`,
    take: exampleTake(doorAltarLap),
    guidedAnswer: { sectionId: 'lap', offset: moveOf(index), click: ALTAR, expect: 'accepted' as const },
  })),
  {
    name: 'Guided takes a click further up the row',
    take: exampleTake(doorAltarLap),
    guidedAnswer: {
      sectionId: 'lap',
      offset: moveOf(1),
      click: floor([STOPS[2].tile[0], STOPS[2].tile[1] + 2]),
      expect: 'accepted',
    },
  },
  {
    name: 'Guided refuses a D tile on the way up',
    take: exampleTake(doorAltarLap),
    guidedAnswer: {
      sectionId: 'lap',
      offset: moveOf(1),
      click: floor(STOPS[4].tile),
      expect: { refused: /Graardor would reach you there/ },
    },
  },
  {
    name: 'Guided refuses a floor click at the turnaround',
    take: exampleTake(doorAltarLap),
    guidedAnswer: {
      sectionId: 'lap',
      offset: moveOf(3),
      click: floor(LAP[3].to.tile),
      expect: { refused: /You clicked the ground\./ },
    },
  },
]);
