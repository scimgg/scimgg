import { walkTo } from '../../tech';
import { attackPart } from './binding';
import lesson from './shadow-west-start.tech';
import { late, rerun, shadowControls, styleTo, without } from './shadowControls';

export default shadowControls(lesson, { missed: 0 }, [
  { name: 'casts LR on Accurate', take: without(-3), attacked: 1 },
  { name: 'never runs from LR', take: without(1), attacked: 5 },
  { name: 'casts from beside the marked tile', take: rerun(1, [29, 43]), passes: true },
  { name: 'casts on Mage Mid / Turn', take: rerun(1, [28, 43]), passes: true },
  { name: 'runs all the way back, and is dragged in', take: rerun(6, [33, 50]), passes: true },
  { name: 'casts from the blank tile, not 2', take: without(13), attacked: 17 },
  { name: 'stays past the middle', take: without(17), attacked: 21 },
  { name: 'turns back a tick later', take: late(17), passes: true },
  { name: 'runs just past the middle', take: rerun(16, [32, 43]), passes: true },
  { name: 'runs far past the middle', take: rerun(16, [28, 38]), passes: true },
  { name: 'stops short of past the middle', take: rerun(16, [33, 44]), attacked: 17 },
  { name: 'Guided takes Longrange', clickOn: -3, click: styleTo(1), expect: 'accepted' },
  {
    name: 'Guided refuses the cast before Longrange',
    clickOn: -3,
    click: attackPart('mage'),
    expect: /isn't asked for/,
  },
  { name: 'Guided takes Accurate after it', clickOn: 2, click: styleTo(0), expect: 'accepted' },
  { name: 'Guided takes the blank tile for the way back', clickOn: 6, click: walkTo([33, 50]), expect: 'accepted' },
  { name: 'Guided takes 2', clickOn: 13, click: walkTo([35, 47]), expect: 'accepted' },
  {
    name: 'Guided refuses a spot the cast does not drag them in from',
    clickOn: 13,
    click: walkTo([33, 49]),
    expect: /next cast would leave you in Olm's sight/,
  },
  { name: 'Guided takes anywhere past the middle', clickOn: 16, click: walkTo([35, 40]), expect: 'accepted' },
  { name: 'Guided refuses the middle', clickOn: 16, click: walkTo([33, 44]), expect: /still see you there/ },
]);
