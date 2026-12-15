import { controls } from '../../controls';
import { exampleTake } from '../../driver';
import { STOPS } from './doorAltar';
import { ALTAR, added, changed, DOOR, EAT, floor, lateOpening, moveOf, shotOf, take } from './lapControls';
import runUnder from './run-under.tech';

/** Graardor appears on tick 10: the opening shot is due on 11, the altar click on 12, the shot from A on 15. */
const own = exampleTake(runUnder).crossing;
const at = (offset: number) => 10 + offset;

export default controls(runUnder, [
  {
    name: 'idle',
    take: {},
    failsOn: { sectionId: 'crossing', evidence: 'opening shot', kind: 'outcome', tick: at(shotOf(0)) },
  },
  {
    name: 'shoots a tick late',
    take: take('crossing', lateOpening(own)),
    failsOn: { sectionId: 'crossing', evidence: 'opening shot', kind: 'outcome', tick: at(shotOf(0)) },
  },
  {
    // Case B: the floor the altar click leads to, which runs the same way and does not hold him.
    name: 'clicks the floor in front of the altar instead',
    take: take('crossing', changed(own, moveOf(0), floor(STOPS[3].tile))),
    failsOn: { sectionId: 'crossing', evidence: 'altar crossing', kind: 'outcome', tick: at(moveOf(0)) },
  },
  {
    name: 'clicks the door instead',
    take: take('crossing', changed(own, moveOf(0), DOOR)),
    failsOn: { sectionId: 'crossing', evidence: 'altar crossing', kind: 'outcome', tick: at(moveOf(0)) },
  },
  {
    // Case B by food: the altar click is called off a tick into the run.
    name: 'eats while running under him',
    take: take('crossing', added(own, moveOf(0) + 1, EAT)),
    failsOn: { sectionId: 'crossing', evidence: 'altar crossing', kind: 'outcome', tick: at(moveOf(0) + 1) },
  },
  {
    name: 'does not shoot from the first A tile',
    take: take('crossing', changed(own, shotOf(1), null, 'shot')),
    failsOn: { sectionId: 'crossing', evidence: 'shot from the first A tile', kind: 'outcome', tick: at(shotOf(1)) },
  },
  {
    name: 'Guided takes the altar',
    take: exampleTake(runUnder),
    guidedAnswer: { sectionId: 'crossing', offset: moveOf(0), click: ALTAR, expect: 'accepted' },
  },
  {
    name: 'Guided refuses the floor the altar click leads to',
    take: exampleTake(runUnder),
    guidedAnswer: {
      sectionId: 'crossing',
      offset: moveOf(0),
      click: floor(STOPS[3].tile),
      expect: { refused: /You clicked the ground\. Click the altar\./ },
    },
  },
]);
