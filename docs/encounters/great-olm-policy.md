# Great Olm — Policy

Design and UX policy for the Great Olm (`great_olm`) encounter:

- **Beta Badge**: Marked `isWorkInProgress: true` in `src/encounters/modules.ts` while elemental phases land in follow-up PRs.
- **Opening Camera**: Defaults to facing the East wall (`yaw: 270, pitch: -52, zoom: 220`) from the south-center entrance `[32, 38]`. Selecting `Olm Wall = West` in setup automatically flips the opening camera to face West (`yaw: 90, pitch: -52, zoom: 220`).
- **Portrait**: Uses Olmlet (`7520`) in `BossPortrait` because Great Olm's combat NPC definitions (`7553`/`7554`/`7555`) use invisible clickbox model `32709`.
- **Clickboxes**: Head (`7554`) binds to its posed animated LOC `29881` body sub-model (`32523`, underground faces stripped) so its tall `32709` cube never steals clicks from the hands; Left and Right Claws (`7555`/`7553`) bind to full 5×5 footprint boxes at their cache-scaled heights (`1.21` / `0.75` tiles) with `useBoundingBox: true` so the full 5×5 square above each hand is clickable without diagonal-triangle spillover.
- **Practice Controls**: Exposes setup choices (`Start Phase`, `Olm Wall`), solo-drill aids (`Start 4:1 (Mage Dead)`, `Head FOV Overlay`), mechanic toggles (`Olm Attacks`, `Specials`), and debug triggers for Left Claw specials, Prayer Spheres, Life Siphon, and phase jumps.
- **Capture-Verified Audio**: `olmAudioRules` only maps synth/area sound IDs verified 1:1 against RSProx packet captures (`1021, 1551, 1784, 3405, 3749, 3821`) and OpenRS2 cache 2772 rather than guessing unverified IDs into `ALL_SOUND_IDS`.
