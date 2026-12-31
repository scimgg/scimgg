import { walkTo } from '../../tech';
import lesson from './shadow-west-three-one.tech';
import { rerun, shadowControls, without } from './shadowControls';

export default shadowControls(lesson, { missed: 35 }, [
  { name: 'casts from the blank tile, not 3', take: without(37), attacked: 41 },
  { name: 'casts from the blank tile, not 1', take: without(49), attacked: 53 },
  { name: 'Guided takes anywhere past the middle', clickOn: 51, click: walkTo([31, 41]), expect: 'accepted' },
  { name: 'Guided takes 3', clickOn: 37, click: walkTo([35, 45]), expect: 'accepted' },
  { name: 'runs back to the blank tile after 3', take: rerun(41, [33, 50]), attacked: 49 },
  { name: 'casts from 1 on the way back too, as the packs do', take: rerun(41, [35, 49]), passes: true },
  { name: 'Guided takes 1', clickOn: 41, click: walkTo([35, 49]), expect: 'accepted' },
]);
