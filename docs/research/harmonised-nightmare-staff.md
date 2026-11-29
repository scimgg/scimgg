# Harmonised Nightmare staff

Covers the Harmonised Nightmare staff (`ItemID.NIGHTMARE_STAFF_HARMONISED = 24423`). Gameval names are
from RuneLite (BSD-2-Clause), `runelite-api/src/main/java/net/runelite/api/gameval/`, commit
`31bc6440d20f26b0df355491bf03e6b20d78d77e`. Wiki pages were read on 2026-11-29 at the revisions
given. It is accepted with a limitation (`WEAPON_VERIFICATION_LIMITATIONS` in
`src/data/equipmentVerification.ts`).

## Combat

From [/w/Harmonised_Nightmare_staff](https://oldschool.runescape.wiki/w/Harmonised_Nightmare_staff)
(rev 15344005):

- A staff (`staff` category), speed 5, with the Nightmare staff's 15% magic damage, a catalog stat.
  It has no special attack.
- **Cast speed.** "When casting offensive spells from the standard spellbook, the harmonised Nightmare
  staff reduces the cast time from 5 (3.0s) to 4 (2.4s) ticks ... The 4-tick spell speed only
  applies when autocasting. Manually casting spells with the staff equipped will result in a 5-tick
  attack speed." `getSpellCastSpeed` in `src/core/combat/weaponCombatData.ts` gives 4 for a standard
  autocast and the ordinary 5 otherwise; `PlayerAutoAttackSystem` asks it for a manual cast's speed.
- **Autocasting.** It "can autocast offensive standard spells, but cannot autocast any other spells
  (including Ancient Magicks and the Arceuus spellbook)". Like every staff here, it is not held to
  that: the autocast picker follows the loadout's spellbook, not the weapon. That is the accepted
  limitation.

Its attack is the spell it casts, so its animations, graphics and sounds are the spells' own
(`src/data/spellVisuals.ts`).

## Observations

Observed in game (community encounter recordings): six recordings in which other players autocast
Surge spells (animation 9145) with the staff. Of the intervals between one player's consecutive
casts of 4 to 10 ticks, 25 were 4 ticks and 4 were 5 (the 5-tick ones may be manual casts or a
delayed attack). Nine shorter intervals, of 1 or 2 ticks, cannot be casts at either speed and were
left out.

## Tests

`autocast.test.ts` and `equipmentSupport.test.ts`.
