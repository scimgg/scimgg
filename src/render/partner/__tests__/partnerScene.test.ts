import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { type AudioEngine, coreAudioRules, EventAudioPlayer, FrameSoundTracker } from '../../../audio';
import type { GameEvent } from '../../../core/events/types';
import type { ReplayDisplayFrame } from '../../../core/ReplayRecorder';
import { SimulationEngine } from '../../../core/SimulationEngine';
import { LobbyEncounter } from '../../../encounters/lobby/LobbyEncounter';
import { DEFAULT_ENTITY_HIDER_OPTIONS, type EntityHiderOptions } from '../../../types/entityHider';
import { type PartnerState, PrayerType, type SimulationState } from '../../../types/simulation';
import type { RenderQueue } from '../../core/commands';
import { SpotAnimRenderer } from '../../effects/SpotAnimRenderer';
import { fakeAnimationSystem, settleGhostLoads } from '../../ghost/__tests__/ghostFixtures';
import { PlayerAnimationController } from '../../player/PlayerAnimationController';
import type { RenderContext } from '../../scene/types';
import { PartnerActors } from '../PartnerActors';
import { moved, partnerEvent, partnerState, stood } from './partnerFixtures';
import { bodyOf, context, in2D, isMesh, loadedScene } from './partnerSceneFixtures';

let baseState: SimulationState;

beforeEach(() => {
  baseState = {
    ...new SimulationEngine({ encounter: new LobbyEncounter(), combatSeed: 1 }).getState(),
    currentTick: 10,
    playerPosition: [30, 30],
    playerPreviousPosition: [30, 30],
    playerMovementPath: [],
    npcs: [],
  };
});

afterEach(() => {
  vi.restoreAllMocks();
});

function stateAt(tick: number, partners?: readonly PartnerState[]): SimulationState {
  return { ...baseState, currentTick: tick, ...(partners ? { partners } : {}) };
}

/** Draws `ctx`, lets the gear it asked for load, and draws it again. */
async function drawLoaded(draw: (ctx: RenderContext) => RenderQueue, ctx: RenderContext): Promise<RenderQueue> {
  draw(ctx);
  await settleGhostLoads();
  return draw(ctx);
}

const tileOf = (queue: RenderQueue, id: string) => [...(bodyOf(queue, id)[0]?.modelMatrix ?? [])].slice(12, 14);
/** The OSRS angle a body's matrix turns it to. */
const angleOf = (queue: RenderQueue, id: string) => {
  const [body] = bodyOf(queue, id);
  if (!body) return undefined;
  return ((Math.atan2(body.modelMatrix[8], body.modelMatrix[0]) * 1024) / Math.PI + 2048) % 2048;
};
const comparable = (queue: RenderQueue) =>
  queue.commands.map((command) =>
    isMesh(command)
      ? {
          ...command,
          contentsRevision: undefined,
          modelMatrix: [...command.modelMatrix],
          positions: [...command.positions],
        }
      : command,
  );

describe('simulated partners in the scene', () => {
  it('draws two opaque bodies that move and turn on their own, beside the user', async () => {
    const { scene, draw } = await loadedScene();
    const one = partnerState({ facingAngle: 512 });
    const two = partnerState({ id: 'partner:2', label: 'Tank', position: [40, 40], facingAngle: 1024 });
    await drawLoaded(draw, context(stateAt(10, [one, two]), 0.5));
    const state = stateAt(11, [
      moved(
        one,
        [
          [19, 20],
          [18, 20],
        ],
        512,
      ),
      stood(two, { facingAngle: 1536 }),
    ]);
    const queue = draw(context(state, 0.5));

    const parts = bodyOf(queue, 'partner:1');
    expect(parts.map(({ depth, blend, playerBody }) => [depth, blend, playerBody])).toEqual([
      ['sorted', undefined, 'partner:1'],
      ['read', 'normal', undefined],
    ]);
    expect([...(parts[0].perVertexAlphas ?? [])].every((alpha) => alpha === 1)).toBe(true);
    expect(tileOf(queue, 'partner:1')).toEqual([19.5, 20.5]);
    expect(angleOf(queue, 'partner:1')).toBeCloseTo(512);
    expect(tileOf(queue, 'partner:2')).toEqual([40.5, 40.5]);
    expect(angleOf(queue, 'partner:2')).toBeCloseTo(1536);
    const user = queue.commands.filter(isMesh).find(({ meshId }) => meshId.startsWith('player-model'));
    expect([...(user?.modelMatrix ?? [])].slice(12, 14)).toEqual([30.5, 30.5]);
    scene.dispose();
  });

  it('on the user’s tile draws only the user, and names the partners apart', async () => {
    const { scene, draw } = await loadedScene();
    const together = [
      partnerState({ position: [30, 30] }),
      partnerState({ id: 'partner:2', label: 'Tank', position: [30, 30] }),
    ];
    const queue = await drawLoaded(draw, context(stateAt(10, together), 0.5));
    const sorted = queue.commands.filter(isMesh).filter(({ depth }) => depth === 'sorted');
    expect(sorted.map(({ playerBody }) => playerBody)).toEqual([undefined]);
    expect(scene['partners'].attachment('partner:1')).toBeNull();
    expect(scene['partners'].position('partner:1')).toEqual([30, 30]);
    expect(queue.tileMarkerLabels?.map(({ text }) => text)).toEqual(['Mage', 'Tank']);
    const [first, second] = queue.tileMarkerLabels ?? [];
    expect(second.screenY - first.screenY).toBeGreaterThanOrEqual(14);

    const flat = draw(in2D(stateAt(10, together), 0.5));
    const names = flat.commands.filter((command) => command.kind === 'text2d').map((command) => command.text);
    expect(names).toEqual(['Mage', 'Tank']);
    const dots = flat.commands.filter((command) => command.kind === 'circle2d');
    const rim = Math.max(...dots.filter(({ zIndex }) => (zIndex ?? 0) < 59.5).map(({ radiusPx }) => radiusPx));
    const user = dots.find(({ zIndex }) => zIndex === 61);
    expect(rim).toBeGreaterThan(user?.radiusPx ?? Number.POSITIVE_INFINITY);
    scene.dispose();
  });

  it('draws the first of two partners in one place, and the other once it steps out', async () => {
    const { scene, draw } = await loadedScene();
    const one = partnerState();
    const two = partnerState({ id: 'partner:2', label: 'Tank' });
    const together = await drawLoaded(draw, context(stateAt(10, [one, two]), 0.5));
    expect(bodyOf(together, 'partner:1')).not.toEqual([]);
    expect(bodyOf(together, 'partner:2')).toEqual([]);
    const apart = draw(context(stateAt(11, [stood(one), moved(two, [[21, 20]], 1536)]), 0.5));
    expect(bodyOf(apart, 'partner:2')).not.toEqual([]);
    scene.dispose();
  });

  it('plays a covered partner’s graphic on undrawn, and shows it once the partner steps out', async () => {
    const { scene, draw } = await loadedScene();
    const actorId = 'partner:1';
    const covered = partnerState({ position: [30, 30] });
    await drawLoaded(draw, context(stateAt(10, [covered]), 0.5));
    const update = vi.spyOn(SpotAnimRenderer.prototype, 'upsert');
    vi.spyOn(SpotAnimRenderer.prototype, 'isLoaded').mockReturnValue(true);
    const graphicAt = () => {
      const request = update.mock.calls
        .map(([call]) => call)
        .filter(({ spotAnimId }) => spotAnimId === 700)
        .at(-1);
      if (request?.transform.kind !== 'dynamic') throw new Error('No graphic');
      return request.transform.resolve(11, 11.5, null)?.position.slice(0, 2) ?? null;
    };
    const events = [partnerEvent(11, { type: 'player_graphic_applied', spotAnimId: 700, sequenceId: 501, actorId })];
    draw(context(stateAt(11, [covered]), 0.2, { events }));
    expect(graphicAt()).toBeNull();
    draw(context(stateAt(11, [partnerState({ position: [25, 25] })]), 0.6, { events }));
    expect(graphicAt()).toEqual([25.5, 25.5]);
    scene.dispose();
  });

  it('reloads only the partner whose gear changed, wearing it on the frame that shows it', async () => {
    const { scene, loader, draw } = await loadedScene();
    const one = partnerState();
    const two = partnerState({ id: 'partner:2', position: [40, 40] });
    // The scene reuses its queue, so what an earlier frame drew is read before the next is built.
    const meshIds = (queue: RenderQueue) => [one, two].map(({ id }) => bodyOf(queue, id)[0].meshId);
    const before = meshIds(await drawLoaded(draw, context(stateAt(10, [one, two]), 0.2)));
    expect(loader.loadPlayerModel).toHaveBeenCalledTimes(2);

    const swapped = stateAt(11, [stood(one, { equipment: { weapon: 4151 } }), stood(two)]);
    const after = meshIds(draw(context(swapped, 0.1)));
    expect(loader.loadPlayerModel).toHaveBeenCalledTimes(3);
    expect(loader.loadPlayerModel).toHaveBeenLastCalledWith(expect.anything(), { weapon: 4151 });
    expect(after[0]).not.toBe(before[0]);
    expect(after[1]).toBe(before[1]);
    scene.dispose();
  });

  it('plays a partner’s events on that partner and never on the user', async () => {
    const { scene, draw } = await loadedScene();
    const partners = [partnerState(), partnerState({ id: 'partner:2', position: [40, 40] })];
    await drawLoaded(draw, context(stateAt(10, partners), 0.5));
    const signal = vi.spyOn(PlayerAnimationController.prototype, 'enqueueSignal');
    const actorId = 'partner:1';
    const events = [
      partnerEvent(11, { type: 'item_consumed', track: 'food', itemId: 385, actorId }),
      partnerEvent(11, { type: 'spell_self_cast', animationId: 500, spotAnimId: 600, actorId }),
      partnerEvent(11, { type: 'player_graphic_applied', spotAnimId: 700, sequenceId: 501, actorId }),
      partnerEvent(11, { type: 'player_forced_move', from: [20, 20], to: [20, 18], sequenceId: 502, actorId }),
      partnerEvent(11, { type: 'hit_applied', targetId: actorId, damage: 1, blocked: false }),
      partnerEvent(11, { type: 'attack_started', sourceId: actorId, targetId: 'boss', weaponId: 4151, style: 'melee' }),
    ];
    draw(context(stateAt(11, partners), 0.2, { events }));

    const controller = scene['partners']['actors'].get(actorId)?.body.controller;
    expect(signal.mock.contexts.every((played) => played === controller)).toBe(true);
    // The shove after its own hit, and the attack last.
    expect(signal.mock.calls.map(([{ type }]) => type)).toEqual([
      'consume',
      'attack',
      'block',
      'block',
      'attack',
      'attack',
    ]);
    signal.mockClear();
    expect(scene['playerAnimController']?.getFrameState()?.seqId).toBe(808);
    const poses = [...scene['partners']['actors'].values()].map(
      ({ body }) => body['body']?.controller.getFrameState()?.seqId,
    );
    // The whip swing for the attacker; the other partner idles.
    expect(poses).toEqual([1658, 808]);
    expect(scene['playerGraphicController']['activeGraphic']).toBeNull();
    expect(scene['partners']['actors'].get(actorId)?.graphic['activeGraphic']).toMatchObject({ spotAnimId: 700 });

    // The same event without an actor stays the user's.
    draw(context(stateAt(12, partners), 0, { events: [partnerEvent(12, { type: 'item_consumed' })] }));
    expect(signal.mock.calls).toEqual([[{ type: 'consume' }]]);
    expect(signal.mock.contexts).toEqual([scene['playerAnimController']]);
    scene.dispose();
  });

  it('plays a tick’s events once, when they are first seen, as the user’s are', async () => {
    const { scene, draw } = await loadedScene();
    const partner = partnerState();
    await drawLoaded(draw, context(stateAt(10, [partner]), 0.9));
    const events = [partnerEvent(11, { type: 'item_consumed', actorId: partner.id })];
    const signal = vi.spyOn(PlayerAnimationController.prototype, 'enqueueSignal');
    // The live viewport can see them a frame before the state they belong to.
    draw(context(stateAt(10, [partner]), 1, { events }));
    expect(scene['partners']['actors'].get(partner.id)?.body.controller?.getFrameState()?.seqId).toBe(829);
    draw(context(stateAt(11, [partner]), 0, { events }));
    expect(signal).toHaveBeenCalledTimes(1);
    scene.dispose();
  });

  it('shows its own prayer, splats and health bar by the user’s rules', async () => {
    const { scene, draw } = await loadedScene();
    const hurt = partnerState({ hp: 33, activePrayer: PrayerType.ProtectMagic });
    const quiet = await drawLoaded(draw, context(stateAt(10, [hurt]), 0.5));
    expect(quiet.healthBars ?? []).toEqual([]);
    expect(quiet.overheadIcons).toContainEqual(
      expect.objectContaining({ key: 'prayer-overhead-partner:1', iconPath: '/assets/ui/overhead_magic.png' }),
    );
    const events = [
      partnerEvent(11, { type: 'hitsplat_spawned', targetId: hurt.id, amount: 66, hitsplatType: 'damage' }),
      partnerEvent(11, {
        type: 'overhead_text',
        anchor: { kind: 'actor', actorId: hurt.id },
        overheadText: 'Ow',
        durationCycles: 150,
      }),
    ];
    const hit = draw(context(stateAt(11, [hurt]), 0.5, { events }));
    expect(hit.hitsplats).toEqual([
      expect.objectContaining({ amount: 66, key: 'hitsplat-partner:1-slot-0', screenX: 205 }),
    ]);
    expect(hit.healthBars).toEqual([expect.objectContaining({ key: 'partner:1-healthbar', ratio: 1 / 3 })]);
    expect(hit.overheadTexts).toEqual([expect.objectContaining({ text: 'Ow', screenX: 205 })]);
    scene.dispose();
  });

  it('leaves out its body or its 2D under Entity Hider’s Hide others options, its clips playing on', async () => {
    const { scene, draw } = await loadedScene();
    const partner = partnerState({ hp: 33, activePrayer: PrayerType.ProtectMagic });
    const hiding = (ctx: RenderContext, options: Partial<EntityHiderOptions>): RenderContext => ({
      ...ctx,
      options: { ...ctx.options, entityHider: { ...DEFAULT_ENTITY_HIDER_OPTIONS, ...options } },
    });
    const parts = (queue: RenderQueue) => ({
      body: bodyOf(queue, partner.id).length > 0,
      name: (queue.tileMarkerLabels ?? []).length > 0,
      icon: (queue.overheadIcons ?? []).some(({ key }) => key === 'prayer-overhead-partner:1'),
      splat: (queue.hitsplats ?? []).length > 0,
      bar: (queue.healthBars ?? []).some(({ key }) => key === 'partner:1-healthbar'),
    });
    await drawLoaded(draw, context(stateAt(10, [partner]), 0.5));
    const events = [
      partnerEvent(11, { type: 'hitsplat_spawned', targetId: partner.id, amount: 66, hitsplatType: 'damage' }),
      partnerEvent(11, { type: 'item_consumed', actorId: partner.id }),
    ];
    const state = stateAt(11, [partner]);

    expect(parts(draw(hiding(context(state, 0.2, { events }), { hideOthers: true })))).toEqual({
      body: false,
      name: true,
      icon: true,
      splat: true,
      bar: true,
    });
    expect(scene['partners']['actors'].get(partner.id)?.body.controller?.getFrameState()?.seqId).toBe(829);
    expect(parts(draw(hiding(context(state, 0.3, { events }), { hideOthers2D: true })))).toEqual({
      body: true,
      name: false,
      icon: false,
      splat: false,
      bar: false,
    });

    const flat = (options: Partial<EntityHiderOptions>) => {
      const { commands } = draw(hiding(in2D(state, 0.5), options));
      // The user's own dot is drawn above 59.5.
      const dots = commands.filter(({ kind, zIndex }) => kind === 'circle2d' && (zIndex ?? 0) < 59.45);
      return [dots.length, commands.filter(({ kind }) => kind === 'text2d').length];
    };
    expect(flat({})).toEqual([1, 1]);
    expect(flat({ hideOthers: true })).toEqual([0, 1]);
    expect(flat({ hideOthers2D: true })).toEqual([1, 0]);
    scene.dispose();
  });

  it.each([
    ['3D', context],
    ['2D', in2D],
  ] as const)('keeps the user’s prayer, splats, bar and speech on top on a shared tile in %s', async (_, view) => {
    const { scene, draw } = await loadedScene();
    const partner = partnerState({ position: [30, 30], hp: 33, activePrayer: PrayerType.ProtectMagic });
    const state: SimulationState = {
      ...stateAt(11, [partner]),
      playerHP: 50,
      maxHP: 100,
      activePrayer: PrayerType.ProtectMelee,
    };
    const events = ['player', partner.id].flatMap((targetId, index) => [
      partnerEvent(11, { type: 'hitsplat_spawned', targetId, amount: 10 + index, hitsplatType: 'damage' }),
      partnerEvent(11, {
        type: 'overhead_text',
        anchor: { kind: 'actor', actorId: targetId },
        overheadText: targetId,
        durationCycles: 150,
      }),
    ]);
    await drawLoaded(draw, view(stateAt(10, [partner]), 0.5));
    const queue = draw(view(state, 0.5, { events }));
    // Each layer paints in the order queued, so the last is on top.
    expect(queue.overheadIcons?.map(({ iconPath }) => iconPath)).toEqual([
      '/assets/ui/overhead_magic.png',
      '/assets/ui/overhead_melee.png',
    ]);
    expect(queue.hitsplats?.map(({ amount }) => amount)).toEqual([11, 10]);
    expect(queue.healthBars?.map(({ ratio }) => ratio)).toEqual([1 / 3, 1 / 2]);
    expect(queue.overheadTexts?.map(({ text }) => text)).toEqual([partner.id, 'player']);
    for (const pair of [queue.overheadIcons, queue.hitsplats, queue.healthBars])
      expect([pair?.[0].screenX, pair?.[0].screenY]).toEqual([pair?.[1].screenX, pair?.[1].screenY]);
    scene.dispose();
  });

  it('plays its death clip and is then no longer drawn, in 3D and 2D', async () => {
    const { scene, draw } = await loadedScene();
    await drawLoaded(draw, context(stateAt(10, [partnerState()]), 0.5));
    const dead = partnerState({ alive: false, diedTick: 11, hp: 0 });
    for (let tick = 11; tick < 14; tick++) draw(context(stateAt(tick, [dead]), 0.5));
    const falling = draw(context(stateAt(14, [dead]), 0.5));
    expect(bodyOf(falling, dead.id)).toHaveLength(2);
    expect(scene['partners']['actors'].get(dead.id)?.body.controller?.getFrameState()?.seqId).toBe(836);
    for (let tick = 15; tick < 18; tick++) draw(context(stateAt(tick, [dead]), 0.5));
    const gone = draw(context(stateAt(18, [dead]), 0));
    expect(bodyOf(gone, dead.id)).toEqual([]);
    expect(gone.tileMarkerLabels ?? []).toEqual([]);
    expect(scene['resolveAttachedActor'](dead.id, baseState, [30, 30], 0)).toBeNull();
    // A shot still in the air lands where it fell.
    expect(scene['createActorVisualPositionResolver']([30, 30])(dead.id)).toEqual([20, 20]);

    const flat = await loadedScene();
    expect(flat.draw(in2D(stateAt(13, [dead]), 0.5)).commands.some(({ kind }) => kind === 'text2d')).toBe(true);
    expect(flat.draw(in2D(stateAt(14, [dead]), 0)).commands.some(({ kind }) => kind === 'text2d')).toBe(false);
    scene.dispose();
    flat.scene.dispose();
  });

  it('gives aims and attached graphics the drawn position and facing mid-step', async () => {
    const { scene, draw } = await loadedScene();
    const start = partnerState({ facingAngle: 1536 });
    draw(context(stateAt(10, [start]), 0.5));
    draw(context(stateAt(11, [moved(start, [[21, 20]], 1536)]), 0.25));
    expect(scene['createActorVisualPositionResolver']([30, 30])('partner:1')).toEqual([20.25, 20]);
    expect(scene['resolveAttachedActor']('partner:1', baseState, [30, 30], 0)).toMatchObject({
      position: [20.75, 20.5, expect.closeTo(0)],
      yaw2048: 1536,
    });
    expect(scene['createActorVisualPositionResolver']([30, 30])('player')).toEqual([30, 30]);
    scene.dispose();
  });

  it('fires from the partner’s tile, and an NPC in the fight turns to where the partner is drawn', async () => {
    const { scene, draw } = await loadedScene();
    const start = partnerState();
    draw(context(stateAt(10, [start]), 0.5));
    const launch = vi.spyOn(scene['projectileController'], 'launchProjectile');
    const facing = vi.spyOn(scene['npcInstanceManager'], 'updateNpcVisualFacing');
    const boss = { id: 'boss', npcTypeId: 1, role: 'npc', alive: true, position: [25, 20], size: 1, hp: 1, maxHp: 1 };
    const state = { ...stateAt(11, [moved(start, [[21, 20]], 1536)]), npcs: [boss] } as unknown as SimulationState;
    const shot = { sourceId: start.id, targetId: 'boss', style: 'range', attackKind: 'range_arrow', weaponId: 12926 };
    const events = [partnerEvent(11, { type: 'attack_started', ammoId: 11230, usingSpecialAttack: false, ...shot })];
    draw(context(state, 0.5, { events }));
    expect(launch).toHaveBeenCalledTimes(1);
    const [, , source, , , , tick, targetActorId] = launch.mock.calls[0];
    expect([source, tick, targetActorId]).toEqual([[21, 20], 11, 'boss']);
    const resolvePartner = facing.mock.lastCall?.[2];
    expect(resolvePartner?.(start.id)).toEqual([20.5, 20]);
    expect(resolvePartner?.('player')).toBeNull();
    scene.dispose();
  });

  it('is never clickable and leaves the camera’s and the user’s own state alone', async () => {
    const { scene, draw } = await loadedScene();
    const partners = [partnerState({ position: [30, 30] })];
    await drawLoaded(draw, context(stateAt(10, partners), 0.5));
    expect(scene.getAllNpcHitTestData()).toEqual([]);
    expect(scene.getAllGroundItemHitTestData()).toEqual([]);
    expect(scene['lastPlayerVisualCenter']).toEqual([30.5, 30.5]);
    scene.dispose();
  });

  it('without partners draws and loads exactly what it did, also after some have come and gone', async () => {
    const plain = await loadedScene();
    const visited = await loadedScene();
    const bodies = vi.spyOn(PartnerActors.prototype, 'buildBodies');
    const absent = comparable(plain.draw(context(stateAt(10), 0.5)));
    expect(bodies).not.toHaveBeenCalled();
    expect(plain.loader.loadPlayerModel).not.toHaveBeenCalled();
    expect(comparable(plain.draw(context(stateAt(10, []), 0.5)))).toEqual(absent);

    await drawLoaded(visited.draw, context(stateAt(10, [partnerState()]), 0.5));
    expect(comparable(visited.draw(context(stateAt(10), 0.7)))).toEqual(
      comparable(plain.draw(context(stateAt(10), 0.7))),
    );
    expect(visited.scene['partners'].isEmpty).toBe(true);
    plain.scene.dispose();
    visited.scene.dispose();
  });
});

describe('simulated partners live and in replay', () => {
  /** Ten ticks of two partners: a run, a shove, a gear swap, an attack, eating, and a death. */
  function fight(): ReplayDisplayFrame[] {
    const ticks: (readonly [PartnerState, GameEvent[]])[] = [];
    let one = partnerState({ facingAngle: 512 });
    const push = (next: PartnerState, events: GameEvent[] = []) => {
      one = next;
      ticks.push([next, events]);
    };
    push(one);
    push(
      moved(
        one,
        [
          [20, 21],
          [21, 22],
        ],
        1280,
      ),
    );
    push(stood(one, { equipment: { weapon: 4151 }, facingAngle: 0, attackTarget: 'boss' }), [
      partnerEvent(12, { type: 'attack_started', sourceId: one.id, targetId: 'boss', weaponId: 4151, style: 'melee' }),
    ]);
    push(stood(one, { position: [21, 19], forcedMove: { from: [21, 22], to: [21, 19] }, attackTarget: null }), [
      partnerEvent(13, { type: 'player_forced_move', from: [21, 22], to: [21, 19], sequenceId: 502, actorId: one.id }),
    ]);
    push(stood(one, { activePrayer: PrayerType.ProtectRange }), [
      partnerEvent(14, { type: 'item_consumed', track: 'food', itemId: 385, actorId: one.id }),
    ]);
    push(stood(one, { alive: false, diedTick: 15, hp: 0, activePrayer: null }));
    for (let tick = 16; tick < 24; tick++) push(stood(one));
    return ticks.map(([partner, events], index) => {
      const other = partnerState({ id: 'partner:2', position: [40, 40], facingAngle: index % 2 === 0 ? 0 : 512 });
      return { state: stateAt(10 + index, [partner, other]), events };
    });
  }

  const replayed = (frames: ReplayDisplayFrame[], index: number, progress: number): RenderContext => {
    const { state, events } = frames[index];
    return context(state, progress, {
      events: [...events],
      replayHistory: { frames, throughFrameIndex: index },
      timeline: { timelineKey: 'replay', paused: true, timeMs: (state.currentTick + progress) * 600 },
    });
  };

  it('poses a partner from the recording on a direct seek, forward or back', async () => {
    const frames = fight();
    const { scene, draw } = await loadedScene();
    const at = (index: number, progress: number) => {
      const queue = draw(replayed(frames, index, progress));
      if (bodyOf(queue, 'partner:1').length === 0) return null;
      const clip = scene['partners']['actors'].get('partner:1')?.body.controller?.getFrameState();
      return [clip?.seqId, clip?.currentFrameIndex];
    };
    expect(at(8, 0.5)).toEqual([836, 0]);
    expect(at(2, 0.5)).toEqual([1658, 0]);
    expect(at(12, 0.5)).toBeNull();
    expect(at(4, 0.5)).toEqual([829, 0]);
    // The shove cut the swing, and the eating the shove.
    expect(at(3, 0.5)).toEqual([502, 0]);
    expect(at(5, 0.5)).toEqual([829, 1]);
    scene.dispose();
  });

  it('carries a clip over a takeover into live play', async () => {
    const frames = fight();
    const { scene, draw } = await loadedScene();
    const restoredPresentation = { tick: 14, history: { frames: frames.slice(0, 5), throughFrameIndex: 4 } };
    const held = context(frames[4].state, 0, { restoredPresentation, events: [...frames[4].events] } as never);
    await drawLoaded(draw, held);
    const next = stateAt(15, [stood(frames[4].state.partners?.[0] ?? partnerState())]);
    draw(context(next, 0.5, { restoredPresentation } as never));
    // Still eating, though its event was only ever seen in the history.
    expect(scene['partners']['actors'].get('partner:1')?.body.controller?.getFrameState()?.seqId).toBe(829);
    for (let frames = 0; frames < 150; frames++) draw(context(next, 0.9, { restoredPresentation } as never));
    expect(scene['partners']['actors'].get('partner:1')?.body.controller?.getFrameState()?.seqId).toBe(808);
    scene.dispose();
  });

  it('sounds its swing alone, once and from where it stands, the same live and in replay', async () => {
    baseState = { ...baseState, playerPosition: [22, 22], playerPreviousPosition: [22, 22] };
    // Every clip has a sound of its own id, so one that should be silent would show.
    // Each type is made once, as the cache loader does: a new one tells the scene its clips were replaced.
    const types = new Map<number, object>();
    const system = {
      ...fakeAnimationSystem(),
      loadSeqType: (id: number) => {
        const type = types.get(id) ?? {
          id,
          isSkeletalSeq: () => false,
          isLooping: () => false,
          frameSounds: new Map([[0, [{ id, loops: 0, location: 0, retain: 0 }]]]),
        };
        types.set(id, type);
        return type;
      },
    } as unknown as ReturnType<typeof fakeAnimationSystem>;
    const listen = async (frames: ReplayDisplayFrame[], inReplay: boolean) => {
      const { scene, draw } = await loadedScene();
      scene.setAnimationSystem(system);
      const play = vi.fn();
      const audio = { play } as unknown as AudioEngine;
      scene.setFrameSoundTracker(new FrameSoundTracker(audio));
      scene.setEventAudioPlayer(new EventAudioPlayer(audio, coreAudioRules));
      for (const [index, { state, events }] of frames.entries())
        for (const progress of [0, 0.4, 0.8]) {
          const timeMs = (state.currentTick + progress) * 600;
          const ctx = inReplay
            ? { ...replayed(frames, index, progress), timeline: { timelineKey: 'replay', paused: false, timeMs } }
            : context(state, progress, { events: [...events] });
          draw(ctx);
        }
      scene.dispose();
      // The user stands idle throughout.
      return play.mock.calls.filter(([, , trigger]) => trigger !== 'frame:seq=808,f=0');
    };
    const frames = fight();
    const died = partnerEvent(15, { type: 'actor_died', actorId: 'partner:1' });
    frames[5] = { ...frames[5], events: [...frames[5].events, died] };
    const live = await listen(frames, false);
    // One tile off for the swing, three for the death where the shove left it.
    expect(live).toEqual([
      [2720, { channel: 'area', volume: 1 }, 'event:attack_started'],
      [1658, { channel: 'area', volume: 1 }, 'frame:seq=1658,f=0'],
      [512, { channel: 'area', volume: 12 / 15 }, 'event:actor_died'],
    ]);
    expect(await listen(frames, true)).toEqual(live);

    const alone = frames.map(({ state }) => ({ state: { ...state, partners: undefined }, events: [] }));
    expect(await listen(alone, false)).toEqual([]);
  });

  it("places a partner's own graphic with it, and leaves every other effect as it was", () => {
    const partners = new PartnerActors(new SpotAnimRenderer());
    const effect = (actorId: string) => ({ actorId, seqId: 1, currentFrame: 0, seqType: null, position: null });
    const effects = [effect('spotanim:player-graphic-active'), effect('spotanim:player-graphic-partner:1')];
    expect(partners.frameSoundStates(effects, null)).toBe(effects);

    const listed = [partnerState()];
    partners.place({
      partners: listed,
      userPosition: [30, 30],
      clock: undefined,
      tickProgress: 0,
      cycle: 300,
      animationSystem: null,
      groundZ: () => 0,
    });
    expect(partners.frameSoundStates(effects, null)).toEqual([
      effects[0],
      { ...effects[1], position: [20.5, 20.5], otherPlayer: true },
    ]);
  });
});
