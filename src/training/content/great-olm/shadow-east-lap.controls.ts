import lesson from './shadow-east-lap.tech';
import { rerun, shadowControls, without } from './shadowControls';

export default shadowControls(lesson, { missed: 0 }, [
  { name: 'never goes back to Accurate', take: without(2), attacked: 33 },
  { name: 'forgets Longrange at the end', take: without(38), attacked: 41 },
  { name: 'casts from 1 on the way back too, as the packs do', take: rerun(21, [30, 39]), passes: true },
  { name: 'skips a cast', take: without(20), missed: 20 },
]);
