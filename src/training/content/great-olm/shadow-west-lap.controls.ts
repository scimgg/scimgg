import { walkTo } from '../../tech';
import lesson from './shadow-west-lap.tech';
import { shadowControls, without } from './shadowControls';

export default shadowControls(lesson, { missed: 0 }, [
  { name: 'never goes back to Accurate', take: without(2), attacked: 17 },
  { name: 'forgets Longrange at the end', take: without(58), attacked: 61 },
  { name: 'skips a cast', take: without(30), missed: 30 },
  { name: 'Guided refuses staying in sight', clickOn: 26, click: walkTo([33, 48]), expect: /still see you there/ },
]);
