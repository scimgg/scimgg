import { tech } from '../../tech';
import { shadowLesson } from './shadowCycle';

/** The 8:1's one drag the turn needs: from 1, then past the middle and back. It opens on TANK's last cast. */
export default tech({
  id: 'olm-shadow-east-one',
  title: 'Cast from tile 1',
  goalVersion: 1,
  topic: '8:1 mage hand',
  practiceFor: 'olm-shadow-east-lap',
  about: 'Cast from tile 1 without letting Olm attack.',
  teaching: {
    focus:
      'Cast from tile 1. The drag gives you time to run past the middle before Olm can attack. Cast on the way back.',
    ending: 'Olm turned instead of attacking. LR is next.',
  },
  ...shadowLesson({ wall: 'east', from: 22, until: 37 }, { fov: true }),
});
