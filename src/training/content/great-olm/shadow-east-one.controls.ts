import { walkTo } from '../../tech';
import lesson from './shadow-east-one.tech';
import { late, rerun, shadowControls, without } from './shadowControls';

export default shadowControls(lesson, { missed: 25 }, [
  { name: 'casts from LR, not 1', take: without(29), attacked: 33 },
  { name: 'stays past the middle', take: without(33), attacked: 37 },
  { name: 'turns back a tick later', take: late(33), passes: true },
  { name: 'stops short of past the middle', take: rerun(31, [31, 44]), attacked: 33 },
  { name: 'Guided takes anywhere past the middle', clickOn: 31, click: walkTo([33, 48]), expect: 'accepted' },
  { name: 'Guided refuses the middle', clickOn: 31, click: walkTo([31, 44]), expect: /still see you there/ },
  { name: 'Guided takes 1', clickOn: 29, click: walkTo([30, 39]), expect: 'accepted' },
  { name: 'Guided takes LR', clickOn: 26, click: walkTo([31, 38]), expect: 'accepted' },
]);
