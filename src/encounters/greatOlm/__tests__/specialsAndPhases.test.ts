import { describe, expect, it } from 'vitest';
import { isEncounterVisualEvent } from '../../../core/events/encounterVisual';
import {
  OLM_HEAD_ACTIVE_LOC_ID,
  OLM_HEAD_ACTOR_ID,
  OLM_HEAD_EMPTY_LOC_ID,
  OLM_LEFT_CLAW_ACTIVE_LOC_ID,
  OLM_LEFT_CLAW_ACTOR_ID,
  OLM_LEFT_CLAW_EMPTY_LOC_ID,
  OLM_RIGHT_CLAW_ACTIVE_LOC_ID,
  OLM_RIGHT_CLAW_ACTOR_ID,
  OLM_RIGHT_CLAW_EMPTY_LOC_ID,
  OLM_SEQS,
  OLM_SPOTANIMS,
} from '../../../npcs/olm/constants';
import { type Coordinate, type MechanicsConfig, PrayerType } from '../../../types/simulation';
import { OLM_NPC_SPAWNS, OLM_WALL_LOC_PLACEMENTS, type OlmSide } from '../constants';
import { GreatOlmEncounter } from '../GreatOlmEncounter';
import { OlmSceneObjectController } from '../OlmSceneObjectController';
import { createOlmTestEngine, olmState } from './olmTestHelpers';

function makeEngine(mechanics: Partial<MechanicsConfig> = {}, startPos: Coordinate = [37, 41], seed = 4242) {
  return createOlmTestEngine(
    startPos,
    {
      infiniteHealth: true,
      infiniteStamina: true,
      olmAttacks: false,
      olmSpecials: true,
      olmSide: 'east',
      olmStartPhase: '1',
      ...mechanics,
    },
    seed,
  );
}

describe('Great Olm combat rules, specials, and phase progression', () => {
  it('protects Head before Head Phase and scales wrong-style damage by 1/3 on claws', () => {
    const encounter = new GreatOlmEncounter(1);
    const rules = encounter.getEngineRules();
    const fakeCtx = {} as never;

    const headNpc = encounter.createNpcs().find((n) => n.id === OLM_HEAD_ACTOR_ID);
    const leftNpc = encounter.createNpcs().find((n) => n.id === OLM_LEFT_CLAW_ACTOR_ID);
    const rightNpc = encounter.createNpcs().find((n) => n.id === OLM_RIGHT_CLAW_ACTOR_ID);
    if (!headNpc || !leftNpc || !rightNpc || !rules.resolveTargetHitDamage) {
      throw new Error('Missing Olm NPCs or damage hook');
    }

    // Head immune in P1.
    expect(
      rules.resolveTargetHitDamage(
        { target: headNpc, style: 'range', attackKind: 'range_arrow', damage: 60, accurate: true },
        fakeCtx,
      ),
    ).toEqual({ kind: 'damage', damage: 0, blockStatDrains: true });

    // Left Claw: full melee, 1/3 magic/ranged.
    expect(
      rules.resolveTargetHitDamage(
        { target: leftNpc, style: 'melee', attackKind: 'melee_stab', damage: 45, accurate: true },
        fakeCtx,
      ),
    ).toEqual({ kind: 'damage', damage: 45 });
    expect(
      rules.resolveTargetHitDamage(
        { target: leftNpc, style: 'magic', attackKind: 'magic_shadow', damage: 45, accurate: true },
        fakeCtx,
      ),
    ).toEqual({ kind: 'damage', damage: 15 });

    // Right Claw: full magic, 1/3 melee/ranged.
    expect(
      rules.resolveTargetHitDamage(
        { target: rightNpc, style: 'magic', attackKind: 'magic_shadow', damage: 45, accurate: true },
        fakeCtx,
      ),
    ).toEqual({ kind: 'damage', damage: 45, blockStatDrains: true });
    expect(
      rules.resolveTargetHitDamage(
        { target: rightNpc, style: 'melee', attackKind: 'melee_slash', damage: 45, accurate: true },
        fakeCtx,
      ),
    ).toEqual({ kind: 'damage', damage: 15, blockStatDrains: true });
  });

  it('clenches Left Claw after >= 30 melee damage while Right Claw is alive, blocking damage and Elder maul drains', () => {
    const engine = makeEngine({ olmAttacks: false, olmStartPhase: '1' }, [37, 41], 7);
    engine.setEquipment({ weapon: 22978 }); // Dragon hunter lance
    engine.setAttackTarget(OLM_LEFT_CLAW_ACTOR_ID);

    let clenchedAtTick = -1;
    for (let tick = 1; tick <= 60; tick++) {
      engine.advanceTick([37, 41]);
      if (olmState(engine).leftClaw.state === 'clenched') {
        clenchedAtTick = tick;
        break;
      }
    }
    expect(clenchedAtTick).toBeGreaterThan(0);
    expect(olmState(engine).leftClaw.clenchTicks).toBeGreaterThan(0);

    // While clenched, Elder maul spec deals 0 damage and cannot drain defence.
    const hpBefore = engine.getState().npcs.find((n) => n.id === OLM_LEFT_CLAW_ACTOR_ID)?.hp ?? 0;
    engine.setEquipment({ weapon: 21003 }); // Elder maul
    engine.queueSpecialAttackToggle();
    engine.setAttackTarget(OLM_LEFT_CLAW_ACTOR_ID);
    for (let i = 0; i < 8; i++) engine.advanceTick([37, 41]);

    const hpAfter = engine.getState().npcs.find((n) => n.id === OLM_LEFT_CLAW_ACTOR_ID)?.hp ?? 0;
    expect(hpAfter).toBe(hpBefore);
  });

  it('resolves Crystal Burst (shove + damage), Lightning (freeze + prayer disable), Teleport Portal, and Life Siphon', () => {
    // 1) Crystal Burst: 4 ticks later erupts on player tile, deals 20-30 typeless and shoves off tile.
    const burstEngine = makeEngine({}, [33, 44], 11);
    burstEngine.executeEncounterCommand({ encounter: 'great_olm', type: 'trigger-crystal-burst' });
    expect(olmState(burstEngine).crystalBursts).toHaveLength(1);
    for (let i = 0; i < 4; i++) burstEngine.advanceTick([33, 44]);
    expect(burstEngine.getState().damageHistory.some((h) => h.source === 'OlmCrystalBurst')).toBe(true);
    expect(burstEngine.getState().playerPosition).not.toEqual([33, 44]);

    // 2) Lightning: freezes movement for 5 ticks and disables protection prayers for 5 ticks,
    //    while keeping in-range attacks and re-enabling prayers + movement cleanly on unlock.
    const lightEngine = makeEngine({}, [37, 41], 12);
    lightEngine.setEquipment({ weapon: 22978 });
    lightEngine.queueProtectionPrayer(PrayerType.ProtectMagic);
    lightEngine.advanceTick([37, 41]);
    expect(lightEngine.getState().activePrayer).toBe(PrayerType.ProtectMagic);

    lightEngine.executeEncounterCommand({ encounter: 'great_olm', type: 'trigger-lightning' });
    const bolts = olmState(lightEngine).lightningBolts;
    expect(bolts.length).toBeGreaterThan(0);

    const targetBolt = bolts[0];
    const interceptY = Math.max(38, Math.min(50, targetBolt.y + targetBolt.dy * 3));
    let electrocuted = false;
    for (let i = 0; i < 15; i++) {
      lightEngine.advanceTick([targetBolt.x, interceptY]);
      if (lightEngine.getState().damageHistory.some((h) => h.source === 'OlmLightning')) {
        electrocuted = true;
        break;
      }
    }
    expect(electrocuted).toBe(true);
    expect(lightEngine.getState().activePrayer).toBeNull();
    expect(olmState(lightEngine).playerFrozenTicks).toBe(5);
    const frozenPos = [...lightEngine.getState().playerPosition] as Coordinate;
    const walkAway: Coordinate = [frozenPos[0] === 30 ? 35 : 30, frozenPos[1]];
    for (let i = 0; i < 5; i++) {
      // Protection prayer stays locked out through T+4 (5 ticks inclusive of hit tick T) and re-enables at T+5.
      lightEngine.queueProtectionPrayer(PrayerType.ProtectMagic);
      lightEngine.advanceTick(walkAway);
      expect(lightEngine.didLastTickDiscardWalkTarget()).toBe(true);
      expect(lightEngine.getState().playerPosition).toEqual(frozenPos);
      expect(lightEngine.getState().activePrayer).toBe(i < 4 ? null : PrayerType.ProtectMagic);
    }
    expect(olmState(lightEngine).playerFrozenTicks).toBe(0);
    // Unlock tick (T+6): movement works again and protection prayer stays active.
    lightEngine.advanceTick(walkAway);
    expect(lightEngine.didLastTickDiscardWalkTarget()).toBe(false);
    expect(lightEngine.getState().playerPosition).not.toEqual(frozenPos);
    expect(lightEngine.getState().activePrayer).toBe(PrayerType.ProtectMagic);

    // 3) Teleport Portal: standing away from portal after 8 ticks teleports player and deals distance-scaled damage.
    const portalEngine = makeEngine({}, [30, 44], 13);
    portalEngine.executeEncounterCommand({ encounter: 'great_olm', type: 'trigger-portal' });
    const portal = olmState(portalEngine).portals[0];
    expect(portal).toBeDefined();
    for (let i = 0; i < 8; i++) portalEngine.advanceTick([30, 44]);
    expect(portalEngine.getState().playerPosition).toEqual([portal.x, portal.y]);
    expect(portalEngine.getState().damageHistory.some((h) => h.source === 'OlmPortal')).toBe(true);

    // 4) Life Siphon: distance-scaled projectiles (1355) land within 5 ticks, spawning 2 pools (5t duration);
    //    standing off deals 20 dmg + heals Head 100.
    const siphonEngine = makeEngine({ olmStartPhase: 'head' }, [32, 44], 34);
    siphonEngine.setBossHp(500);
    siphonEngine.executeEncounterCommand({ encounter: 'great_olm', type: 'trigger-life-siphon' });
    for (let i = 0; i < 5; i++) {
      siphonEngine.advanceTick([32, 44]);
      if (olmState(siphonEngine).lifeSiphons.length > 0) break;
    }
    const pools = olmState(siphonEngine).lifeSiphons;
    expect(pools.length).toBe(2);
    const offTile: Coordinate = pools.some((p) => p.x === 28 && p.y === 38) ? [28, 39] : [28, 38];
    for (let i = 0; i < 6; i++) siphonEngine.advanceTick(offTile);
    expect(siphonEngine.getState().damageHistory.some((h) => h.source === 'OlmLifeSiphon')).toBe(true);
    expect(siphonEngine.getState().npcs.find((n) => n.id === OLM_HEAD_ACTOR_ID)?.hp).toBe(600);
  });

  it('absorbs Left Claw hits as healing through real P3 Auto-Heal specials without overhealing past maxHp', () => {
    // Drive P3 into the 4th SPECIAL slot (Left Claw Auto-Heal, seq 7367 with Mage Hand dead).
    const p3HealEngine = makeEngine(
      { olmStartPhase: '3', olmAttacks: true, olmSpecials: true, olmMageHandDead: true },
      [37, 41],
      14,
    );
    p3HealEngine.setEquipment({
      weapon: 22978,
      shield: 12954,
      amulet: 29804,
      body: 30779,
      legs: 30781,
      hands: 22981,
    });
    // Damage Left Claw before Auto-Heal arrives so a real heal can be observed.
    p3HealEngine.setAttackTarget(OLM_LEFT_CLAW_ACTOR_ID);
    let enteredAutoHeal = false;
    for (let t = 1; t <= 80; t++) {
      p3HealEngine.advanceTick([37, 41]);
      if (olmState(p3HealEngine).leftClaw.autoHealTicks > 0) {
        enteredAutoHeal = true;
        break;
      }
      // Stop damaging once HP is well below maxHp so the claw does not die before Auto-Heal.
      const clawHp = p3HealEngine.getState().npcs.find((n) => n.id === OLM_LEFT_CLAW_ACTOR_ID)?.hp ?? 600;
      if (clawHp <= 450) {
        p3HealEngine.setAttackTarget(null);
      }
    }
    expect(enteredAutoHeal).toBe(true);
    const hpAtAutoHealStart = p3HealEngine.getState().npcs.find((n) => n.id === OLM_LEFT_CLAW_ACTOR_ID)?.hp ?? 0;
    expect(hpAtAutoHealStart).toBeLessThan(600);

    // Attack during Auto-Heal: Left Claw heals instead of taking damage and stays <= maxHp (600).
    p3HealEngine.setAttackTarget(OLM_LEFT_CLAW_ACTOR_ID);
    let sawHealSplat = false;
    for (let i = 0; i < 12; i++) {
      p3HealEngine.advanceTick([37, 41]);
      if (
        p3HealEngine
          .getLastTickEvents()
          .some(
            (ev) =>
              ev.type === 'hitsplat_spawned' && ev.targetId === OLM_LEFT_CLAW_ACTOR_ID && ev.hitsplatType === 'heal',
          )
      ) {
        sawHealSplat = true;
      }
      const curHp = p3HealEngine.getState().npcs.find((n) => n.id === OLM_LEFT_CLAW_ACTOR_ID)?.hp ?? 0;
      expect(curHp).toBeLessThanOrEqual(600);
    }
    const hpAfterAutoHeal = p3HealEngine.getState().npcs.find((n) => n.id === OLM_LEFT_CLAW_ACTOR_ID)?.hp ?? 0;
    expect(sawHealSplat).toBe(true);
    expect(hpAfterAutoHeal).toBeGreaterThan(hpAtAutoHealStart);
  });

  it('resolves Prayer Spheres after 6 ticks: halves prayer (respecting infinitePrayer and 0-point depletion) or halves HP', () => {
    const prayed = makeEngine({ infiniteHealth: false }, [33, 44], 21);
    prayed.executeEncounterCommand({ encounter: 'great_olm', type: 'trigger-prayer-sphere', sphere: 'magic' });
    prayed.queueProtectionPrayer(PrayerType.ProtectMagic);
    for (let i = 0; i < 5; i++) prayed.advanceTick([33, 44]);
    // Still in flight after 5 ticks.
    const beforeSphereImpact = prayed.getState();
    const prayerPointsBefore = beforeSphereImpact.stats.prayer.current;
    const prayerStatePointsBefore = beforeSphereImpact.prayerState.points;
    expect(prayerPointsBefore).toBeGreaterThan(90);
    prayed.advanceTick([33, 44]);
    expect(prayed.getState().stats.prayer.current).toBeLessThanOrEqual(50);
    // Prior snapshot must remain immutable across Prayer Sphere prayer halving.
    expect(beforeSphereImpact.stats.prayer.current).toBe(prayerPointsBefore);
    expect(beforeSphereImpact.prayerState.points).toBe(prayerStatePointsBefore);
    expect(prayed.getState().damageHistory.some((h) => h.source === 'OlmPrayerSphere')).toBe(false);

    // Infinite Prayer suppresses the prayer drain while still resolving the matched sphere without HP damage.
    const infinitePrayerEngine = makeEngine({ infiniteHealth: false, infinitePrayer: true }, [33, 44], 23);
    infinitePrayerEngine.executeEncounterCommand({
      encounter: 'great_olm',
      type: 'trigger-prayer-sphere',
      sphere: 'magic',
    });
    infinitePrayerEngine.queueProtectionPrayer(PrayerType.ProtectMagic);
    for (let i = 0; i < 6; i++) infinitePrayerEngine.advanceTick([33, 44]);
    expect(infinitePrayerEngine.getState().prayerState.points).toBe(99);
    expect(infinitePrayerEngine.getState().damageHistory.some((h) => h.source === 'OlmPrayerSphere')).toBe(false);

    // Halving 1 Prayer point to 0 must cleanly shut down active prayers and emit prayer_depleted.
    const lowPrayerEngine = makeEngine({ infiniteHealth: false }, [33, 44], 24);
    lowPrayerEngine.executeEncounterCommand({
      encounter: 'great_olm',
      type: 'trigger-prayer-sphere',
      sphere: 'magic',
    });
    lowPrayerEngine.queueProtectionPrayer(PrayerType.ProtectMagic);
    lowPrayerEngine.applyAction({ type: 'offensivePrayer', prayer: PrayerType.Augury });
    for (let i = 0; i < 5; i++) lowPrayerEngine.advanceTick([33, 44]);
    lowPrayerEngine.prayerState.points = 1;
    lowPrayerEngine.advanceTick([33, 44]);
    expect(lowPrayerEngine.getState().prayerState.points).toBe(0);
    expect(lowPrayerEngine.getState().activePrayer).toBeNull();
    expect(lowPrayerEngine.getState().boostPrayers).toEqual([]);
    expect(lowPrayerEngine.getLastTickEvents().some((ev) => ev.type === 'prayer_depleted')).toBe(true);

    const missed = makeEngine({ infiniteHealth: false }, [33, 44], 22);
    const startHp = missed.getState().playerHP;
    missed.executeEncounterCommand({ encounter: 'great_olm', type: 'trigger-prayer-sphere', sphere: 'range' });
    for (let i = 0; i < 5; i++) missed.advanceTick([33, 44]);
    expect(missed.getState().damageHistory.some((h) => h.source === 'OlmPrayerSphere')).toBe(false);
    missed.advanceTick([33, 44]);
    const sphereHit = missed.getState().damageHistory.find((h) => h.source === 'OlmPrayerSphere');
    expect(sphereHit?.effectiveDamage).toBe(Math.floor(startHp / 2));
  });

  it('enforces P3 34-tick cripple/revive, advances to Head Phase when both claws die, and reaches Victory', () => {
    // 1) P3 cripple and 34-tick revive when second claw is left alive:
    const p3Engine = makeEngine({ olmStartPhase: '3', olmAttacks: false }, [37, 41], 51);
    p3Engine.setEquipment({ weapon: 22978 });
    p3Engine.setAttackTarget(OLM_LEFT_CLAW_ACTOR_ID);

    let crippled = false;
    for (let tick = 1; tick <= 400; tick++) {
      p3Engine.advanceTick([37, 41]);
      if (olmState(p3Engine).leftClaw.state === 'crippled') {
        crippled = true;
        break;
      }
    }
    expect(crippled).toBe(true);
    expect(olmState(p3Engine).leftClaw.crippleTicks).toBe(34);

    // Still crippled 33 ticks after defeat tick; revives at full HP on the 34th tick.
    p3Engine.setAttackTarget(null);
    for (let i = 0; i < 33; i++) p3Engine.advanceTick([37, 41]);
    expect(olmState(p3Engine).leftClaw.state).toBe('crippled');
    p3Engine.advanceTick([37, 41]);
    expect(olmState(p3Engine).leftClaw.state).toBe('active');
    const revivedLeft = p3Engine.getState().npcs.find((n) => n.id === OLM_LEFT_CLAW_ACTOR_ID);
    expect(revivedLeft?.alive).toBe(true);
    expect(revivedLeft?.hp).toBe(revivedLeft?.maxHp);

    // 2) Jump to Head Phase and kill Great Olm Head -> Victory!
    const headEngine = makeEngine({ olmStartPhase: 'head', olmAttacks: false }, [33, 44], 52);
    headEngine.setBossHp(1);
    headEngine.setEquipment({ weapon: 20997 });
    headEngine.setSelectedAttackStyleIndex(1);
    headEngine.setCombatSupplies({
      equippedAmmo: { id: 11212 },
      quiverAmmo: null,
      runePouch: null,
      blowpipe: null,
      selectedSpell: null,
      spellbook: 'standard',
    });
    headEngine.setAttackTarget(OLM_HEAD_ACTOR_ID);

    for (let tick = 1; tick <= 30; tick++) {
      headEngine.advanceTick([33, 44]);
      if (headEngine.getEncounterOutcome().phase === 'victory') break;
    }
    expect(headEngine.getEncounterOutcome().phase).toBe('victory');
    expect(olmState(headEngine).isComplete).toBe(true);
  });

  it.each([
    'east',
    'west',
  ] as const)('swaps Olm to the opposite wall after killing both hands in P1 and P2 (start side: %s)', (startSide) => {
    const oppositeSide: OlmSide = startSide === 'east' ? 'west' : 'east';
    const startPos: Coordinate = startSide === 'east' ? [37, 48] : [28, 39];
    const engine = makeEngine({ olmSide: startSide, olmStartPhase: '1', olmAttacks: false }, startPos, 61);
    const controller = new OlmSceneObjectController();

    const defeatBothClawsAndTransition = (
      currentSide: OlmSide,
      expectedNextPhase: 2 | 3,
      expectedNextSide: OlmSide,
    ) => {
      const mageTile: Coordinate = currentSide === 'east' ? [37, 48] : [28, 39];
      const meleeTile: Coordinate = currentSide === 'east' ? [37, 40] : [28, 48];

      // Kill Right Claw first with Tumeken's shadow so Left Claw cripples to solo idle (7363 -> 7365).
      engine.setEquipment({ weapon: 27275, head: 21018, body: 21021, legs: 21024, amulet: 12002 });
      engine.setSelectedAttackStyleIndex(0);
      engine.setAttackTarget(OLM_RIGHT_CLAW_ACTOR_ID);
      for (let i = 0; i < 300; i++) {
        engine.advanceTick(mageTile);
        if (olmState(engine).rightClaw.state === 'defeated') break;
      }
      expect(olmState(engine).rightClaw.state).toBe('defeated');
      expect(olmState(engine).leftClaw.seqId).toBe(OLM_SEQS.leftClaw.crippleFromOpen);

      // Kill Left Claw with Dragon hunter lance to trigger 35t phase transition (44t fall -> firstAction).
      engine.setEquipment({
        weapon: 22978,
        shield: 12954,
        amulet: 29804,
        body: 30779,
        legs: 30781,
        hands: 22981,
      });
      engine.setSelectedAttackStyleIndex(0);
      engine.setAttackTarget(OLM_LEFT_CLAW_ACTOR_ID);
      let fallTick = -1;
      for (let i = 0; i < 300; i++) {
        engine.advanceTick(meleeTile);
        if (olmState(engine).transitionTicks > 0) {
          fallTick = engine.getState().currentTick;
          break;
        }
      }
      expect(fallTick).toBeGreaterThan(0);
      expect(engine.getState().npcs.some((n) => n.id === OLM_HEAD_ACTOR_ID)).toBe(false);

      engine.setAttackTarget(null);
      for (let i = 0; i < 50; i++) {
        engine.advanceTick(meleeTile);
        if (olmState(engine).transitionTicks === 0 && olmState(engine).phase === expectedNextPhase) break;
      }
      const riseTick = engine.getState().currentTick;
      expect(riseTick - fallTick).toBe(35);

      const nextSnap = olmState(engine);
      expect(nextSnap.phase).toBe(expectedNextPhase);
      expect(nextSnap.side).toBe(expectedNextSide);

      const expectedSpawns = OLM_NPC_SPAWNS[expectedNextSide];
      const npcs = engine.getState().npcs;
      expect(npcs.find((n) => n.id === OLM_HEAD_ACTOR_ID)).toMatchObject({
        position: expectedSpawns.head,
        facingAngle: expectedSpawns.facingAngle,
      });
      expect(npcs.find((n) => n.id === OLM_LEFT_CLAW_ACTOR_ID)).toMatchObject({
        position: expectedSpawns.leftClaw,
        facingAngle: expectedSpawns.facingAngle,
      });
      expect(npcs.find((n) => n.id === OLM_RIGHT_CLAW_ACTOR_ID)).toMatchObject({
        position: expectedSpawns.rightClaw,
        facingAngle: expectedSpawns.facingAngle,
      });

      const specs = controller.update({
        currentTick: engine.getState().currentTick,
        interpolatedTick: engine.getState().currentTick,
        state: engine.getState(),
        terrainHeights: null,
      });
      const byId = new Map(specs.map((s) => [s.id, s]));
      const nextWall = OLM_WALL_LOC_PLACEMENTS[expectedNextSide];
      const oldWall = OLM_WALL_LOC_PLACEMENTS[currentSide];
      expect(byId.get(`olm-wall-${expectedNextSide}-head`)?.data).toMatchObject({
        locId: OLM_HEAD_ACTIVE_LOC_ID,
        rotation: nextWall.rotation,
      });
      expect(byId.get(`olm-wall-${expectedNextSide}-left`)?.data).toMatchObject({
        locId: OLM_LEFT_CLAW_ACTIVE_LOC_ID,
        rotation: nextWall.rotation,
      });
      expect(byId.get(`olm-wall-${expectedNextSide}-right`)?.data).toMatchObject({
        locId: OLM_RIGHT_CLAW_ACTIVE_LOC_ID,
        rotation: nextWall.rotation,
      });
      expect(byId.get(`olm-wall-${currentSide}-head`)?.data).toMatchObject({
        locId: OLM_HEAD_EMPTY_LOC_ID,
        rotation: oldWall.rotation,
      });
      expect(byId.get(`olm-wall-${currentSide}-left`)?.data).toMatchObject({
        locId: OLM_LEFT_CLAW_EMPTY_LOC_ID,
        rotation: oldWall.rotation,
      });
      expect(byId.get(`olm-wall-${currentSide}-right`)?.data).toMatchObject({
        locId: OLM_RIGHT_CLAW_EMPTY_LOC_ID,
        rotation: oldWall.rotation,
      });
    };

    expect(olmState(engine).phase).toBe(1);
    expect(olmState(engine).side).toBe(startSide);

    // P1 -> P2 swaps side.
    defeatBothClawsAndTransition(startSide, 2, oppositeSide);

    // P2 -> P3 swaps back to the starting side.
    defeatBothClawsAndTransition(oppositeSide, 3, startSide);
  });

  it('matches live OSRS 44t fall->firstAction cadence, 2t Head crystals, solo claw specs, and 41+5*dist auto delays', () => {
    // 1) Continuous auto impact delay: endDelayCycles = 41 + 5 * dist, hitsplat arrival = max(1, floor((endDelayCycles - 1) / 30)).
    for (const [playerPos, expectedEndCycles, expectedImpactDelay] of [
      [[36, 44], 51, 1], // dist = 2 -> endDelay = 51 -> 1t
      [[33, 44], 66, 2], // dist = 5 -> endDelay = 66 -> 2t
      [[28, 44], 91, 3], // dist = 10 -> endDelay = 91 -> 3t
    ] as const) {
      const autoEngine = makeEngine({ olmAttacks: true, olmSpecials: false }, [...playerPos], 81);
      let projEndCycles: number | null = null;
      let hitTick: number | null = null;
      for (let t = 1; t <= 8; t++) {
        autoEngine.advanceTick([...playerPos]);
        for (const ev of autoEngine.getLastTickEvents()) {
          if (isEncounterVisualEvent(ev)) {
            const p = ev.projectiles?.find(
              (pr) => pr.spotAnimId === OLM_SPOTANIMS.magicAuto || pr.spotAnimId === OLM_SPOTANIMS.rangeAuto,
            );
            if (p && projEndCycles === null) {
              projEndCycles = p.endDelayCycles;
              expect(p).toMatchObject({
                startDelayCycles: 32,
                slope: 5,
                startOffset: 0,
                startHeight: 340,
                endHeight: 160,
              });
            }
          }
          if (ev.type === 'hit_applied' && ev.targetId === 'player' && hitTick === null) {
            hitTick = ev.tick;
          }
        }
      }
      expect(projEndCycles).toBe(expectedEndCycles);
      expect(hitTick).toBe(4 + expectedImpactDelay);
    }

    // 2) Solo Left Claw specials play solo seqs (7366, 7368, 7369) when Mage Hand is dead.
    const soloSpecEngine = makeEngine({ olmAttacks: true, olmSpecials: true, olmMageHandDead: true }, [35, 44], 82);
    const observedClawSpecs: number[] = [];
    for (let t = 1; t <= 50; t++) {
      soloSpecEngine.advanceTick([35, 44]);
      const snap = olmState(soloSpecEngine);
      if (
        snap.leftClaw.seqStartTick === t &&
        (snap.leftClaw.seqId === OLM_SEQS.leftClaw.crystalBurstSoloSpec ||
          snap.leftClaw.seqId === OLM_SEQS.leftClaw.lightningSoloSpec ||
          snap.leftClaw.seqId === OLM_SEQS.leftClaw.portalsSoloSpec)
      ) {
        observedClawSpecs.push(snap.leftClaw.seqId);
      }
    }
    expect(observedClawSpecs).toEqual([
      OLM_SEQS.leftClaw.crystalBurstSoloSpec,
      OLM_SEQS.leftClaw.lightningSoloSpec,
      OLM_SEQS.leftClaw.portalsSoloSpec,
    ]);

    // 3) Head phase ambient ceiling crystals spawn every 2 ticks with spotAnim 1357 and shatter 1358.
    const headCrystalEngine = makeEngine({ olmAttacks: true, olmSpecials: true, olmStartPhase: 'head' }, [33, 44], 83);
    const crystalSpawnTicks: number[] = [];
    const shatterTicks: number[] = [];
    for (let t = 1; t <= 12; t++) {
      headCrystalEngine.advanceTick([33, 44]);
      for (const ev of headCrystalEngine.getLastTickEvents()) {
        if (!isEncounterVisualEvent(ev)) continue;
        if (ev.projectiles?.some((p) => p.spotAnimId === OLM_SPOTANIMS.fallingCrystal && p.endDelayCycles === 120)) {
          crystalSpawnTicks.push(ev.tick);
        }
        if (ev.graphics.some((g) => g.spotAnimId === OLM_SPOTANIMS.fallingCrystalShatter)) {
          shatterTicks.push(ev.tick);
        }
      }
    }
    expect(crystalSpawnTicks).toEqual([2, 4, 6, 8, 10, 12]);
    expect(shatterTicks).toEqual([5, 7, 9, 11]);

    // 4) P1 -> P2 headFall -> firstAction is exact 44 ticks when olmAttacks is enabled.
    const cadenceEngine = makeEngine({ olmAttacks: true, olmSpecials: false }, [37, 48], 86);
    cadenceEngine.setEquipment({ weapon: 27275, head: 21018, body: 21021, legs: 21024, amulet: 12002 });
    cadenceEngine.setSelectedAttackStyleIndex(0);
    cadenceEngine.setAttackTarget(OLM_RIGHT_CLAW_ACTOR_ID);
    for (let i = 0; i < 300; i++) {
      cadenceEngine.advanceTick([37, 48]);
      if (olmState(cadenceEngine).rightClaw.state === 'defeated') break;
    }
    cadenceEngine.setEquipment({ weapon: 22978, amulet: 29804, body: 30779, legs: 30781 });
    cadenceEngine.setAttackTarget(OLM_LEFT_CLAW_ACTOR_ID);
    let p1FallTick = -1;
    for (let i = 0; i < 300; i++) {
      cadenceEngine.advanceTick([37, 40]);
      if (olmState(cadenceEngine).transitionTicks > 0) {
        p1FallTick = cadenceEngine.getState().currentTick;
        break;
      }
    }
    expect(p1FallTick).toBeGreaterThan(0);
    cadenceEngine.setAttackTarget(null);
    let firstActionTick = -1;
    for (let i = 0; i < 60; i++) {
      cadenceEngine.advanceTick([32, 44]);
      const snap = olmState(cadenceEngine);
      if (
        snap.phase === 2 &&
        snap.head.seqStartTick === cadenceEngine.getState().currentTick &&
        snap.head.seqId === OLM_SEQS.headNormal.attackMiddle
      ) {
        firstActionTick = cadenceEngine.getState().currentTick;
        break;
      }
    }
    expect(firstActionTick - p1FallTick).toBe(44);
  });

  it('discards walk target when Crystal Burst shoves the player so they do not walk back onto the crystal', () => {
    const engine = makeEngine({ olmAttacks: false, olmSpecials: false }, [34, 44], 96);
    engine.executeEncounterCommand({ encounter: 'great_olm', type: 'trigger-crystal-burst' });

    let walkTarget: [number, number] | null = [34, 44];
    for (let t = 1; t <= 3; t++) {
      engine.advanceTick(walkTarget);
      expect(engine.getState().playerPosition).toEqual([34, 44]);
      expect(engine.didLastTickDiscardWalkTarget()).toBe(false);
    }

    // Tick 4: Band-3 Crystal Burst erupts, shoves off [34, 44], suppresses Band-4 step, and flags discard.
    engine.advanceTick(walkTarget);
    const burstHit = engine.getState().damageHistory.find((h) => h.source === 'OlmCrystalBurst');
    expect(burstHit?.baseDamage).toBeGreaterThanOrEqual(20);
    expect(burstHit?.baseDamage).toBeLessThanOrEqual(30);
    const shovedPos = [...engine.getState().playerPosition];
    expect(shovedPos).not.toEqual([34, 44]);
    expect(engine.didLastTickDiscardWalkTarget()).toBe(true);

    if (engine.didLastTickDiscardWalkTarget()) {
      walkTarget = null;
    }

    // Next tick stays on the shoved tile rather than walking back onto [34, 44].
    engine.advanceTick(walkTarget ?? [...engine.getState().playerPosition]);
    expect(engine.getState().playerPosition).toEqual(shovedPos);
  });

  it('discards walk target when Teleport Portal warps the player so they do not run back to the origin tile', () => {
    const engine = makeEngine({ olmAttacks: false, olmSpecials: false }, [34, 44], 97);
    engine.executeEncounterCommand({ encounter: 'great_olm', type: 'trigger-portal' });

    const portalSnap = olmState(engine).portals[0];
    expect(portalSnap).toBeDefined();
    const portalTile: [number, number] = [portalSnap.x, portalSnap.y];
    expect(portalTile).not.toEqual([34, 44]);

    let walkTarget: [number, number] | null = [34, 44];
    for (let t = 1; t <= 7; t++) {
      engine.advanceTick(walkTarget);
      expect(engine.getState().playerPosition).toEqual([34, 44]);
      expect(engine.didLastTickDiscardWalkTarget()).toBe(false);
    }

    // Tick 8: Band-3 portal warps player onto portalTile, keeps Band 4 from walking back, and flags discard.
    engine.advanceTick(walkTarget);
    expect(engine.getState().playerPosition).toEqual(portalTile);
    expect(engine.getState().damageHistory.some((h) => h.source === 'OlmPortal')).toBe(true);
    expect(engine.didLastTickDiscardWalkTarget()).toBe(true);

    if (engine.didLastTickDiscardWalkTarget()) {
      walkTarget = null;
    }

    // Next tick remains at portalTile rather than returning to [34, 44].
    engine.advanceTick(walkTarget ?? [...engine.getState().playerPosition]);
    expect(engine.getState().playerPosition).toEqual(portalTile);
  });
});
