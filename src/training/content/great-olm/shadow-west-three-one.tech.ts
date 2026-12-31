import { tech } from '../../tech';
import { shadowLesson } from './shadowCycle';

/** The 12:0's other two drags: from 3 and from 1. It opens on PULL's last cast, which 3 is run to from. */
export default tech({
  id: 'olm-shadow-west-three-one',
  title: 'Cast from tiles 3 and 1',
  goalVersion: 1,
  topic: '12:0 mage hand',
  practiceFor: 'olm-shadow-west-lap',
  about: 'Keep Olm turning as you cast from tiles 3 and 1.',
  teaching: {
    focus: 'Casting from tile 3 drags you past the middle. From tile 1, you need to run as soon as you cast.',
    ending: 'That finishes the cycle. Switch to Longrange for LR.',
  },
  ...shadowLesson({ wall: 'west', from: 34, until: 57 }, { fov: true }),
});
