// @vitest-environment node

import { TECHS } from '../../catalog';
import { displacedContract } from '../displacedContract';

displacedContract(TECHS.filter((lesson) => lesson.id === 'zulrah-steps-together'));
