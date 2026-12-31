import { walkTo } from '../../tech';
import lesson from './shadow-west-pull.tech';
import { late, shadowControls, without } from './shadowControls';

export default shadowControls(lesson, { missed: 25 }, [
  { name: 'stays after PULL', take: without(26), attacked: 29 },
  { name: 'runs a tick late', take: late(26), attacked: 29 },
  { name: 'Guided takes Mage Mid / Turn', clickOn: 26, click: walkTo([28, 43]), expect: 'accepted' },
  { name: 'Guided takes any tile past the middle', clickOn: 26, click: walkTo([32, 42]), expect: 'accepted' },
  { name: 'Guided refuses a tile short of it', clickOn: 26, click: walkTo([33, 45]), expect: /still see you there/ },
]);
