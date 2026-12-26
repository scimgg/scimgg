import { beforeEach, describe, expect, it } from 'vitest';
import { clearResolvedArenaConfigs } from '../../../../core/constants';
import { MovementChooser, type Trail } from '../../../../core/partners/movement';
import { observeTick, type PartnerTick } from '../../../../core/partners/observation';
import { characterTick } from '../../../../core/partners/run';
import { sameTile, type Tile } from '../../../../core/partners/view';
import type { PlayerInput } from '../../../../core/playerInput';
import type { PartnerSetup } from '../../../../core/players/partnerSetup';
import { PLAYER_ACTOR_ID } from '../../../../core/players/playerIds';
import { mulberry32 } from '../../../../core/rng';
import { SimulationEngine } from '../../../../core/SimulationEngine';
import { createEmptyCombatSupplies } from '../../../../types/encounterLoadout';
import { createEmptyInventory } from '../../../../types/inventory';
import { createDefaultStats } from '../../../../types/playerState';
import { restoreArenaGlobalsAfterEach } from '../../__tests__/olmTestHelpers';
import { GreatOlmEncounter } from '../../GreatOlmEncounter';
import { DEEP_BURN_DAMAGE, DEEP_BURN_PULSE_INTERVAL_TICKS, DEEP_BURN_PULSES } from '../../hazards';
import { olmGround } from '../ground';
import { createOlmObserver, type OlmPartnerView, olmFacts } from '../view';

/**
 * `ground.ts` writes out again which tiles each hazard reaches, so whoever changes that in `GreatOlmEncounter` must
 * change it there too. Here partners wander through whole fights, and what the ground says of the tile each stands on
 * is held to what then happens to it.
 */

restoreArenaGlobalsAfterEach();
beforeEach(() => clearResolvedArenaConfigs());

const HP = 5000;
/** What the tile has no say in: attacks to be prayed against, a burn already on it, the poison acid leaves. */
const NOT_THE_TILE = new Set(['GreatOlm', 'OlmPrayerSphere', 'OlmDeepBurn', 'Poison']);
const CAUGHT_BURN = (DEEP_BURN_PULSES - 1) * DEEP_BURN_DAMAGE;
const count = (tally: Record<string, number>, of: string) => {
  tally[of] = (tally[of] ?? 0) + 1;
};
const NO_WISH = { missed: () => 0, distaste: () => 0 };

interface Watched {
  readonly setup: PartnerSetup;
  readonly views: Map<number, OlmPartnerView>;
  /** Where it has been, tick by tick. */
  readonly trail: Trail;
}

function wanderer(slot: number, seed: number): Watched {
  const views: Watched['views'] = new Map();
  const at = (tick: number): OlmPartnerView | undefined => views.get(tick);
  const trail: Trail = {
    heldAfter: (tick) => at(tick)?.self.tile ?? [0, 0],
    passedOn: (tick) => at(tick)?.steps.at(-2) ?? null,
  };
  const random = mulberry32(seed * 31 + slot);
  const observe = createOlmObserver();
  let last: OlmPartnerView | null = null;
  const setup: PartnerSetup = {
    ...{ slot, roleId: 'wanderer', label: 'Wanderer', params: {}, options: {}, stats: createDefaultStats() },
    loadout: { equipment: {}, inventory: createEmptyInventory(), supplies: createEmptyCombatSupplies() },
    startTile: () => [30 + slot, 42],
    createController: () => ({
      observe: (source: PartnerTick) => {
        last = observe(observeTick(source, last, olmFacts(source)));
        views.set(last.tick, last);
      },
      decide: (): readonly PlayerInput[] =>
        random() < 0.3 ? [{ kind: 'walk', to: [28 + Math.floor(random() * 10), 37 + Math.floor(random() * 15)] }] : [],
    }),
  };
  return { setup, views, trail };
}

/** `view` with nothing on the ground. */
const bare = (view: OlmPartnerView): OlmPartnerView => ({
  ...view,
  ...{
    acid: [],
    bursts: [],
    bombs: [],
    bolts: [],
    falling: [],
    walls: [],
    burns: [],
    dropsOn: [],
    siphon: null,
    portal: null,
  },
});

/** Every tile it was on after ticks `from` to `to` is one its steps led to. */
function walkedAll(views: Watched['views'], from: number, to: number): boolean {
  for (let tick = from + 1; tick <= to; tick++) {
    const [was, is] = [views.get(tick - 1), views.get(tick)];
    if (was === undefined || is === undefined || !sameTile(is.steps.at(-1) ?? was.self.tile, is.self.tile))
      return false;
  }
  return true;
}

interface Tally {
  /** Hits taken that the ground had foretold on the tick before, by source. */
  readonly foretold: Record<string, number>;
  readonly wrong: string[];
}

function play(seed: number, phase: string, ticks: number, tally: Tally): void {
  const watched = [1, 2, 3].map((slot) => wanderer(slot, seed));
  const engine = new SimulationEngine({
    encounter: new GreatOlmEncounter(seed),
    startPos: [33, 44],
    mechanics: { infiniteHealth: true, olmAttacks: true, olmSpecials: true, olmStartPhase: phase },
    combatSeed: seed,
    partners: watched.map(({ setup }) => setup),
  });
  for (const { setup } of watched) {
    const actor = engine['worldState'].getPlayerById(`partner:${setup.slot}`);
    if (actor === null) throw new Error('a partner is missing');
    actor.vitals = { hp: HP, maxHp: HP };
    actor.stats = { ...actor.stats, hitpoints: { current: HP, max: HP } };
  }
  while (engine.currentTick < ticks) engine.advanceTick(engine.playerPosition);

  for (const { setup, views, trail } of watched) {
    const id = `partner:${setup.slot}`;
    const took = engine
      .getDamageHistory()
      .filter(({ targetId, source }) => targetId === id && !NOT_THE_TILE.has(source ?? ''))
      // A warp's damage is queued as it happens and lands on the tick after.
      .map(({ tick, source, baseDamage }) => ({ source, baseDamage, on: source === 'OlmPortal' ? tick - 1 : tick }));
    const { heldAfter } = trail;
    const acid = new Set(took.flatMap(({ on, source }) => (source === 'OlmAcidPool' ? [on] : [])));
    for (const [tick, view] of views) {
      const now = tick + 1;
      const next = views.get(now);
      if (next === undefined || now >= ticks - 1) continue;
      // Of two partners who swap, the ground sends the later to the earlier: to that one it says nothing.
      const waits = view.portal?.tick === now && (view.portal.withId?.startsWith('partner:') ?? false);
      const hits = took.filter(
        ({ on, source }) => on === now && !(waits && source === 'OlmPortal' && id < `${view.portal?.withId}`),
      );
      const ground = olmGround(view, NO_WISH);
      const said = ground.outcome(now, heldAfter(tick), trail);
      // What no path can be spared is all of it, but for what follows this one: never more, and the same with nothing.
      const least = ground.atLeast?.(now, heldAfter(tick)) ?? { hits: 0, maxDamage: 0, missed: 0 };
      const all = said ?? { hits: 0, maxDamage: 0, missed: 0 };
      const follows = view.dripTicks > 0 || view.dropsOn.length > 0;
      if (follows ? least.hits > all.hits || least.maxDamage > all.maxDamage : least.maxDamage !== all.maxDamage) {
        tally.wrong.push(`at least ${JSON.stringify(least)} of ${JSON.stringify(all)} at ${now}`);
      }
      // Whose turn comes first decides whether a burn is caught, so the ground may only say too often that one is.
      const own = view.burns.find((burn) => burn.id === id);
      const burnsOn = next.burns.find((burn) => burn.id === id);
      const caught = burnsOn?.next === now + DEEP_BURN_PULSE_INTERVAL_TICKS && (own === undefined || own.until === now);
      const warns = (outcome: typeof said) => (outcome?.maxDamage ?? 0) >= CAUGHT_BURN;
      const warned = warns(said) && hits.length < (said?.hits ?? 0);
      // Where it went from here, its own drips lay behind it: those are known however far off, and nothing else then is.
      const drips = olmGround({ ...bare(view), dripTicks: view.dripTicks }, NO_WISH);
      for (let later = now + 1; later <= now + 6 && later < ticks - 1; later++) {
        // Moved by a portal or a Flame Wall, it was not on its path.
        if (view.dripTicks === 0 || !walkedAll(views, tick, later - 1)) break;
        if (drips.outcome(later, heldAfter(later - 1), trail) === null) continue;
        count(tally.foretold, 'own drip');
        if (!acid.has(later))
          tally.wrong.push(`${id} seed ${seed} P${phase} on ${tick}: no drip of its own at ${later}`);
      }
      const at = `seed ${seed} P${phase} ${id} on ${heldAfter(tick)} at ${now}`;
      const real = hits.map(({ source, baseDamage }) => `${source} ${baseDamage}`).join(', ');
      if (caught) count(tally.foretold, 'caught burn');
      // It may have stepped beside the burner on that very tick.
      if (caught && !warned && !warns(ground.outcome(now + 1, heldAfter(now), trail)))
        tally.wrong.push(`${at}: caught a burn unwarned`);
      else if ((said?.hits ?? 0) - (warned ? 1 : 0) !== hits.length) {
        tally.wrong.push(`${at}: said ${said?.hits ?? 0}, took [${real}]`);
      } else if (hits.reduce((sum, hit) => sum + hit.baseDamage, 0) > (said?.maxDamage ?? 0)) {
        tally.wrong.push(`${at}: said at most ${said?.maxDamage}, took [${real}]`);
      } else for (const { source } of hits) count(tally.foretold, source ?? '?');
    }
  }
}

describe('what the ground says a tile does', () => {
  it('is what the fight does to whoever stands on it', () => {
    const tally: Tally = { foretold: {}, wrong: [] };
    for (const phase of ['1', '2', '3', 'head']) for (let seed = 1; seed <= 6; seed++) play(seed, phase, 260, tally);
    expect(tally.wrong).toEqual([]);
    // Every hazard came up, and often enough to mean something.
    const sources = ['AcidPool', 'CrystalBurst', 'Lightning', 'CrystalBomb', 'TargetedCrystal', 'FallingCrystal'];
    for (const source of [...sources, 'FlameWall', 'LifeSiphon', 'Portal'].map((name) => `Olm${name}`)) {
      expect(tally.foretold[source], source).toBeGreaterThan(5);
    }
    expect(tally.foretold['caught burn']).toBeGreaterThan(5);
    expect(tally.foretold['own drip']).toBeGreaterThan(20);
  }, 60_000);

  it('includes the drips a run leaves on the tiles between, before it is made and after', () => {
    const engine = new SimulationEngine({
      encounter: new GreatOlmEncounter(1),
      startPos: [33, 38],
      mechanics: { infiniteHealth: true, olmAttacks: false, olmStartPhase: '2' },
      combatSeed: 1,
    });
    const observe = createOlmObserver();
    let view: OlmPartnerView | null = null;
    const advance = (to: [number, number]): OlmPartnerView => {
      engine.advanceTick(to);
      const tick = characterTick(engine, PLAYER_ACTOR_ID, null);
      view = observe(observeTick(tick, view, olmFacts(tick)));
      return view;
    };
    engine.queueEncounterCommand({ encounter: 'great_olm', type: 'trigger-acid-drip' });
    const before = advance([33, 38]);
    const after = advance([35, 38]);
    expect(after.self.tile).toEqual([35, 38]);
    // Straight back onto the tile it ran over, which is pooled as it arrives, then the drip's own hit.
    advance([34, 38]);
    const hit = advance([34, 38]).tick;
    const acid = engine.getDamageHistory().filter(({ source }) => source === 'OlmAcidPool');
    expect(acid.map(({ tick }) => tick)).toEqual([hit]);

    const tiles: readonly Tile[] = [
      [33, 38],
      [35, 38],
      [34, 38],
    ];
    const trail: Trail = {
      heldAfter: (tick) => tiles[tick - before.tick],
      passedOn: (tick) => (tick === before.tick + 1 ? [34, 38] : null),
    };
    for (const known of [before, after]) {
      expect(olmGround(known, NO_WISH).outcome(hit, [34, 38], trail), `from ${known.tick}`).toMatchObject({ hits: 1 });
    }
    // Off the way it went there is none.
    expect(olmGround(after, NO_WISH).outcome(hit, [34, 39], trail)).toBeNull();
  });

  it('makes a search leave such a tile alone', () => {
    // Told to be back on the tile it ran over, it goes round it while the pool would burn.
    const wish = { missed: () => 0, distaste: ([x, y]: Tile) => Math.max(Math.abs(x - 34), Math.abs(y - 38)) };
    const engine = new SimulationEngine({
      encounter: new GreatOlmEncounter(1),
      startPos: [33, 38],
      mechanics: { infiniteHealth: true, olmAttacks: false, olmStartPhase: '2' },
      combatSeed: 1,
    });
    const observe = createOlmObserver();
    let view: OlmPartnerView | null = null;
    let to: [number, number] = [33, 38];
    engine.queueEncounterCommand({ encounter: 'great_olm', type: 'trigger-acid-drip' });
    for (let tick = 1; tick <= 16; tick++) {
      engine.advanceTick(to);
      const seen = characterTick(engine, PLAYER_ACTOR_ID, null);
      view = observe(observeTick(seen, view, olmFacts(seen)));
      const step = new MovementChooser().choose(view, null, olmGround(view, wish));
      to = tick === 1 ? [35, 38] : step.kind === 'walk' ? [...step.to] : [...view.self.tile];
    }
    expect(engine.getDamageHistory().filter(({ source }) => source === 'OlmAcidPool')).toEqual([]);
  });
});
