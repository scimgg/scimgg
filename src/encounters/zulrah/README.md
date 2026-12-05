# Zulrah (work in progress)

Zulrah at Zul-Andra: all four rotations, the serpentine (green), magma (red) and tanzanite (blue)
forms, the jad phase, the tail stare and stun, venom clouds, snakelings, venom and the 45–50 damage
cap. Practice controls pin a rotation (Random or 1–4) and toggle each mechanic.

- Sourced facts: [facts spec](../../../docs/encounters/zulrah-facts-spec.md). The facts measured in
  the private gameplay captures zulrah-packet-data-1.txt to zulrah-packet-data-4.txt are pinned in
  [`__tests__/fixtures/zulrahCapture.ts`](./__tests__/fixtures/zulrahCapture.ts);
  [`__tests__/zulrahArenaSight.test.ts`](./__tests__/zulrahArenaSight.test.ts) checks their
  line-of-sight tiles against the pinned cache's arena when `npm run setup` has fetched it.
- Decisions past the evidence: [policy](../../../docs/encounters/zulrah-policy.md).
- Unsettled behavior and what would settle it: [open questions](../../../docs/encounters/zulrah-open-questions.md).

Not simulated: the random out-of-pattern phases the wiki describes after the first rotation.

## Code map

| File | Role |
|---|---|
| [`ZulrahEncounter.ts`](./ZulrahEncounter.ts) | Phase machine (emerge, active, dive, next form), opening, clouds, snakeling landings, outcome |
| [`rotation.ts`](./rotation.ts) | The four rotation tables, spot tiles, rotation stepping and form-change timing |
| [`clouds.ts`](./clouds.ts) | The 9 cloud sites, the captured barrage sequences and the fill, the random fallback (for discussion: [open questions](../../../docs/encounters/zulrah-open-questions.md#clouds)) |
| [`snakelingOrbs.ts`](./snakelingOrbs.ts) | The snakeling orb sites, the captured orb sequences, the random fallback (for discussion: [open questions](../../../docs/encounters/zulrah-open-questions.md#snakelings)) |
| [`controls.ts`](./controls.ts) | Rotation choice and mechanic toggles |
| [`commands.ts`](./commands.ts) | Practice aid: `force-tanzanite-styles` fixes blue's next styles, for the [Basics tutorial](../../tutorial/content/zulrah-basics.ts) demo |
| [`renderConfig.ts`](./renderConfig.ts), [`ZulrahSceneObjectController.ts`](./ZulrahSceneObjectController.ts) | Form clips and the cloud locs, drawn by the common scene from `encounter_visual` cues |
| [`../../npcs/zulrah/zulrah.ts`](../../npcs/zulrah/zulrah.ts) | The Zulrah actor: attack queue and its line-of-sight wait, tail, cloud and snakeling spits, transformation |
| [`../../npcs/zulrah/snakeling.ts`](../../npcs/zulrah/snakeling.ts) | Snakeling definition |
| [`../../npcs/zulrah/constants.ts`](../../npcs/zulrah/constants.ts) | Ids and mechanic constants, each with its source |

Events for tutorials: `zulrah_attack` (form, style, and the player's overhead as the attack is
generated, which is when protection is decided) and `zulrah_tail_slam` (the locked tile, and whether it hit).

Shared engine support it relies on: the island's second map square (the descriptor's `mapSquareOffsets`), hidden NPCs
(`NpcActor.hidden`), the attack lock that keeps Zulrah clickable but not attackable while it surfaces
and sinks (`NpcActor.attackBlockedUntilTick`), a per-NPC hit cap (`incomingHitCap`, which the
player's expected damage and max hit also follow), recoil (`CombatSystem.queueRecoil`), with environmental damage naming its recoil target
(`EnvironmentalDamage.recoilTargetId`) so the tail recoils, the `playerStunned` engine rule, and
venom-immune helms (`data/venomImmunity.ts`).
