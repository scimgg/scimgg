import { controls } from '../../controls';
import { exampleTake } from '../../driver';
import { beforeOffset, protect } from '../../tech';
import doorAltar from './door-altar.tech';
import { STOPS } from './doorAltar';
import { ALTAR, added, changed, moveOf, shotOf, take } from './lapControls';

/**
 * The preparation opens on tick 6 and the first lap on tick 10, when Graardor appears; the sergeants
 * arrive on 14 and Grimspike throws every five ticks from 15.
 */
const own = exampleTake(doorAltar);
const lapAt = (offset: number) => 10 + offset;

export default controls(doorAltar, [
  {
    name: 'idle',
    take: {},
    failsOn: { sectionId: 'prepare', evidence: 'Protect from Missiles', kind: 'checkpoint', tick: 10 },
  },
  {
    name: 'shoots on time but never prays',
    take: { ...own, ...take('prepare', []) },
    failsOn: { sectionId: 'prepare', evidence: 'Protect from Missiles', kind: 'checkpoint', tick: 10 },
  },
  {
    name: 'turns Protect from Missiles on, then off before he appears',
    take: { ...own, ...take('prepare', [...own.prepare, beforeOffset(3, protect(null))]) },
    failsOn: { sectionId: 'prepare', evidence: 'Protect from Missiles', kind: 'checkpoint', tick: 10 },
  },
  {
    name: 'switches to Protect from Melee as he appears',
    take: { ...own, ...take('lap', added(own.lap, shotOf(0), protect('melee'))) },
    failsOn: { sectionId: 'lap', evidence: "Grimspike's axe", kind: 'hazard', cycle: 1, tick: lapAt(5) },
  },
  {
    name: 'turns Protect from Missiles off after his first axe',
    take: { ...own, ...take('lap', added(own.lap, moveOf(1), protect(null))) },
    failsOn: { sectionId: 'lap', evidence: "Grimspike's axe", kind: 'hazard', cycle: 1, tick: lapAt(10) },
  },
  {
    name: 'does not shoot from Shoot-Door',
    take: { ...own, ...take('lap', changed(own.lap, shotOf(3), null, 'shot')) },
    failsOn: { sectionId: 'lap', evidence: STOPS[3].shot, kind: 'outcome', cycle: 1, tick: lapAt(shotOf(3)) },
  },
  {
    name: 'clicks the altar all the way up',
    take: { ...own, ...take('lap', changed(changed(own.lap, moveOf(1), ALTAR), moveOf(2), ALTAR)) },
    passes: true,
  },
]);
