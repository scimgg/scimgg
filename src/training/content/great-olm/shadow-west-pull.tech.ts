import { tech } from '../../tech';
import { shadowLesson } from './shadowCycle';

/** The 12:0's PULL: a cast from out of his sight, whose two tiles are what the run past the middle needs. */
export default tech({
  id: 'olm-shadow-west-pull',
  title: 'Cast PULL and run past the middle',
  goalVersion: 1,
  topic: '12:0 mage hand',
  practiceFor: 'olm-shadow-west-lap',
  about: 'Use the drag from PULL to get past the middle before Olm can attack.',
  teaching: {
    focus:
      'Cast from the blank tile. Run past the middle as your spell leaves. Wait one tick and Olm can still see you.',
    ending: 'Olm turned instead of attacking. After PULL, cast once past the middle and once on the way back.',
  },
  ...shadowLesson({ wall: 'west', from: 22, until: 37 }, { fov: true }),
});
