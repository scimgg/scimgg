import { walkTo } from '../../tech';
import lesson from './shadow-east-start.tech';
import { rerun, shadowControls, styleTo, without } from './shadowControls';

export default shadowControls(lesson, { missed: 0 }, [
  { name: 'casts LR on Accurate', take: without(-3), attacked: 1 },
  { name: 'never runs from LR', take: without(1), attacked: 5 },
  { name: 'waits at LR for the attack', take: without(16), attacked: 21 },
  { name: 'casts from beside the marked tiles', take: rerun(16, [36, 45]), passes: true },
  { name: 'Guided takes Longrange', clickOn: -3, click: styleTo(1), expect: 'accepted' },
  { name: 'Guided takes Accurate after it', clickOn: 2, click: styleTo(0), expect: 'accepted' },
  { name: 'casts on Mage Mid / Turn', take: rerun(1, [37, 45]), passes: true },
  { name: 'runs all the way back, and is dragged in', take: rerun(6, [31, 38]), passes: true },
  { name: 'Guided takes LR for the way back', clickOn: 6, click: walkTo([31, 38]), expect: 'accepted' },
  { name: 'Guided takes Mage Mid / Turn', clickOn: 16, click: walkTo([37, 45]), expect: 'accepted' },
]);
