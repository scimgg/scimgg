import { describe, expect, it } from 'vitest';
import { collectCacheRoots } from '../../../scripts/cacheRoots';
import { discoverCacheUsage } from '../../../scripts/discoverCacheUsage';
import { createOlmHeadActor, createOlmLeftClawActor, createOlmRightClawActor } from '../../npcs/olm/actors';
import type { Coordinate } from '../../types/simulation';
import { applyMonsterStatOverrideToFormulaStats, getMonsterFormulaStats, getMonsterName } from '../monsterData';
import monsters from '../osrs/monsters.json';

/**
 * NPCs the simulator spawns that need no `monsters.json` entry: no Wiki monster infobox, or an
 * untargetable presentation actor or hazard that no combat formula reads.
 */
const WITHOUT_MONSTER_DATA: Readonly<Record<number, string>> = {
  0: 'no NPC: the placeholder sweep target in playerEffectDescriptors.ts',
  7556: 'unnamed Great Olm NPC: the regeneration bar over a downed Mage Hand, untargetable',
  7557: 'unnamed Great Olm NPC: the regeneration bar over a downed Melee Hand, untargetable',
  7558: 'Fire, a Great Olm Flame Wall tile (Douse target; no Wiki infobox)',
  7707: 'Ancestral Glyph',
  7709: 'Rocky support',
  7710: 'Rocky support',
  8371: 'Verzik Phase 1 to 2 transition actor, untargetable',
  8373: 'Verzik Phase 2 to 3 transition actor, untargetable',
  8375: 'Verzik death form, untargetable',
  8376: 'Verzik web: attackable to break it, with placeholder stats; no Wiki infobox is cited for it',
  8377: 'Verzik collapsing pillar, scenery',
  8378: 'Verzik pillar rubble, scenery',
  8380: 'Verzik throne, scenery',
  8339: 'Xarpus while he feeds, untargetable',
  8341: 'Xarpus death form, untargetable',
  8386: 'Verzik tornado, an untargetable hazard',
  10878: 'Lesser ghost thrall (the cache leaves ids 10878-10886 unnamed; thralls are not targetable monsters)',
  10879: 'Superior ghost thrall',
  10880: 'Greater ghost thrall',
  10881: 'Lesser skeleton thrall',
  10882: 'Superior skeleton thrall',
  10883: 'Greater skeleton thrall',
  10884: 'Lesser zombie thrall',
  10885: 'Superior zombie thrall',
  10886: 'Greater zombie thrall',
  11708: 'Orb of Darkness encounter hazard',
  11765: "remains of Tumeken's Warden, untargetable",
  11756: "Tumeken's Warden standing, drawn as his lobby statue and setup portrait, never fought",
  11767: 'phantom behind the Wardens, untargetable',
  11768: 'phantom behind the Wardens, enraged form, untargetable',
  11774: "Zebak's Phantom, an untargetable attacker with fixed hits",
  11775: "Ba-Ba's Phantom, an untargetable attacker with fixed hits",
  12203: 'Odd Figure, the form the Whisperer rises from',
  12208: 'Whisperer tentacle, untargetable hazard',
  12209: 'Floating Column in the Shadow Realm, untargetable',
  12210: 'Floating Column, untargetable',
  12211: 'Lost Soul, untargetable outside the Shadow Realm',
  12212: 'Lost Soul in the Shadow Realm; the Wiki gives it no stats',
  12216: 'Leviathan tail',
  12217: 'Leviathan tail',
  12218: 'Leviathan tail',
  12220: 'Awakened Leviathan abyssal pathfinder',
  12222: 'Awakened Leviathan tornado',
  12225: 'Large Tendril, Vardorvis axe hazard',
  12226: "Vardorvis' Head, untargetable projectile source",
  12227: 'Vardorvis travelling axe hazard',
  12229: 'Vardorvis static axe hazard',
  12823: 'Bee Swarm',
  12824: 'unnamed Colosseum NPC',
  12826: 'unnamed Colosseum NPC',
  12827: 'Sol Heredit, seated',
  12828: 'Volatility gib (unnamed Colosseum NPC)',
  12829: 'Volatility gib (unnamed Colosseum NPC)',
  12830: 'Volatility gib (unnamed Colosseum NPC)',
  12831: 'Volatility gib (unnamed Colosseum NPC)',
  14710: 'Demonic larva (Doom of Mokhaiotl): an Infobox NPC on the Wiki, with no combat stats',
  14711: 'Demonic range larva (Doom of Mokhaiotl): an Infobox NPC, no combat stats',
  14712: 'Demonic magic larva (Doom of Mokhaiotl): an Infobox NPC, no combat stats',
  14713: 'Demonic melee larva (Doom of Mokhaiotl): an Infobox NPC, no combat stats',
  14714: 'Volatile earth (Doom of Mokhaiotl): an Infobox NPC, no combat stats',
  14715: 'Earthen shield (Doom of Mokhaiotl): the protective area, untargetable',
  14788: 'Giant demonic range larva (Doom of Mokhaiotl): an Infobox NPC, no combat stats',
  14789: 'Giant demonic magic larva (Doom of Mokhaiotl): an Infobox NPC, no combat stats',
};

/**
 * Targetable NPCs whose stats come from Wiki monster infoboxes (THIRD_PARTY_NOTICES.md) but have no
 * `monsters.json` row yet. Only the Bucket sync (`scripts/sync-osrs-data.ts`) adds one, and it needs
 * network access and the Wiki's consent (docs/legal/data-provenance.md), so until it is re-run each
 * encounter carries the cited values itself. When a sync adds a row the test below fails: delete the
 * id here and read the stats through `getMonsterFormulaStats`, overriding only the encounter's own
 * values (Verzik's solo HP).
 */
const AWAITING_MONSTER_DATA_SYNC: Readonly<Record<number, string>> = {
  8340: 'Xarpus, Normal Mode (XARPUS_STATS in encounters/xarpus/constants.ts)',
  8372: 'Verzik Vitur, Normal Mode Phase 2 (PHASE_TWO_STATS in encounters/verzik/PhaseTwoCombat.ts)',
  8374: 'Verzik Vitur, Normal Mode Phase 3 (PHASE_THREE_STATS in encounters/verzik/phaseThree.ts)',
  8381: 'Nylocas Ischyros (VERZIK_NYLOCAS_STATS in npcs/verzik/actors.ts)',
  8382: 'Nylocas Toxobolos (VERZIK_NYLOCAS_STATS in npcs/verzik/actors.ts)',
  8383: 'Nylocas Hagios (VERZIK_NYLOCAS_STATS in npcs/verzik/actors.ts)',
  8384: 'Nylocas Athanatos (ATHANATOS_STATS in encounters/verzik/PhaseTwoCombat.ts)',
  8385: 'Nylocas Matomenos (MATOMENOS_STATS in encounters/verzik/PhaseTwoCombat.ts)',
  11762: "Tumeken's Warden (WARDEN_BASE_STATS in npcs/wardens/constants.ts)",
};

describe('monsterData', () => {
  it.each([
    [7706, 'TzKal-Zuk'],
    [7703, 'Jal-Zek'],
    [7702, 'Jal-Xil'],
    [7704, 'JalTok-Jad'],
    [7705, 'Yt-HurKot'],
    [12166, 'Duke Sucellus'],
    [12191, 'Duke Sucellus'],
    [14176, 'Yama'],
  ])('returns the monster name when NPC id %i is known', (npcId, name) => {
    const result = getMonsterName(npcId);

    expect(result).toBe(name);
  });

  it('returns undefined when the monster name has an unknown NPC id', () => {
    const result = getMonsterName(-1);

    expect(result).toBeUndefined();
  });

  // monsters.json is trimmed to the simulator's NPCs (scripts/sync-osrs-data.ts filters by the
  // cache roots), so a newly referenced NPC needs a re-sync, not just a new id.
  it('carries an entry for every NPC the simulator can spawn, and for no other monster', async () => {
    const npcIds = collectCacheRoots(await discoverCacheUsage(process.cwd())).npcs;

    const exempt = { ...WITHOUT_MONSTER_DATA, ...AWAITING_MONSTER_DATA_SYNC };
    expect([...npcIds.keys()].filter((id) => !(id in exempt) && getMonsterName(id) === undefined)).toEqual([]);
    expect(Object.keys(exempt).filter((id) => getMonsterName(Number(id)) !== undefined)).toEqual([]);
    expect(monsters.filter((m) => !m.ids.some((id) => npcIds.has(id))).map((m) => m.name)).toEqual([]);
  });

  it('selects versioned formula stats explicitly for duplicate NPC ids', () => {
    expect(getMonsterFormulaStats(14176, 'Phase 3')?.defensive).toEqual({
      stab: 135,
      slash: 108,
      crush: 449,
      rangedLight: 449,
      rangedStandard: 297,
      rangedHeavy: 449,
      magic: 81,
    });
  });

  it('applies every ranged defence an encounter override names, keeping the rest from the dataset', () => {
    const base = getMonsterFormulaStats(14176, 'Phase 3');

    const restatted = applyMonsterStatOverrideToFormulaStats(base, {
      defensive: { light: 1, heavy: 3 },
      skills: { def: 247 },
    });

    expect(restatted?.defensive).toEqual({
      stab: 135,
      slash: 108,
      crush: 449,
      rangedLight: 1,
      rangedStandard: 297,
      rangedHeavy: 3,
      magic: 81,
    });
    expect(restatted?.levels.defence).toBe(247);
    expect(applyMonsterStatOverrideToFormulaStats(base, { defensive: { standard: 2 } })?.defensive).toMatchObject({
      rangedLight: 449,
      rangedStandard: 2,
      rangedHeavy: 449,
    });
  });

  it('carries the elemental weakness through an encounter restat, and omits it for a monster without one', () => {
    const restatted = applyMonsterStatOverrideToFormulaStats(getMonsterFormulaStats(14176, 'Phase 3'), {
      skills: { def: 247, magic: 1 },
      defensive: { magic: 0 },
    });

    expect(restatted?.elementalWeakness).toEqual({ element: 'water', percent: 50 });
    expect(getMonsterFormulaStats(12821)).not.toHaveProperty('elementalWeakness');
  });

  // The first version of each form's infobox (/w/Doom_of_Mokhaiotl?oldid=15432060): Delve 1, except the
  // burrowed form, which starts at Delve 5.
  it("carries each Doom of Mokhaiotl form from its infobox's first version", () => {
    const row = (id: number) => {
      const { levels, attackSpeed } = monsters.find((m) => m.ids.includes(id))!;
      return { hitpoints: levels.hitpoints, attackSpeed };
    };
    expect(row(14707)).toEqual({ hitpoints: 525, attackSpeed: 6 });
    expect(row(14708)).toEqual({ hitpoints: 525, attackSpeed: 6 });
    expect(row(14709)).toEqual({ hitpoints: 625, attackSpeed: 6 });
  });

  it('gives Great Olm parts xerician + dragon attributes and 50% earth elemental weakness', () => {
    for (const npcId of [7553, 7554, 7555]) {
      expect(getMonsterFormulaStats(npcId)).toMatchObject({
        attributes: ['dragon', 'xerician'],
        elementalWeakness: { element: 'earth', percent: 50 },
      });
    }
  });

  // Each Olm page lists Normal and Challenge Mode under the same ids, and the head's Challenge
  // Mode row comes first, so the actors must name the Normal version (/w/Great_Olm infoboxes).
  it('builds the Great Olm actors from the Normal rows, not Challenge Mode', () => {
    const options = { position: [32, 44] as Coordinate, facingAngle: 512, addedTick: 0 };
    expect(getMonsterFormulaStats(7554)?.levels.defence).toBe(225);
    expect(createOlmHeadActor(options).formulaStats?.levels).toEqual({
      attack: 250,
      strength: 250,
      defence: 150,
      ranged: 250,
      magic: 250,
    });
    expect(createOlmLeftClawActor(options).formulaStats?.levels).toMatchObject({ defence: 175, magic: 175 });
    expect(createOlmRightClawActor(options).formulaStats?.levels).toMatchObject({ defence: 175, magic: 87 });
  });
});
