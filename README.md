# Scim.GG

A browser-based Old School RuneScape combat simulator. Practice boss fights, learn mechanics
through guided lessons, and replay your attempts to work on the moments that matter.

Scim.GG runs locally in your browser. No account or backend is required.

[Discord](https://discord.gg/ScjNrusYeD) · [Report a bug or mechanic](https://github.com/scimgg/scimgg/issues/new/choose) · [Contributing](./CONTRIBUTING.md) · [License](#license)

## Encounters

Each link opens that fight on [scim.gg](https://scim.gg/).

| Encounter | What you can practice |
|---|---|
| [Yama](https://scim.gg/yama/) | Phase 3, on its own or with a contract: [Forfeit Breath](https://scim.gg/yama/forfeit-breath/), [Glyphic Attenuation](https://scim.gg/yama/glyphic-attenuation/), [Sensory Clouding](https://scim.gg/yama/sensory-clouding/), [Divine Severance](https://scim.gg/yama/divine-severance/), or [Bloodied Blows](https://scim.gg/yama/bloodied-blows/) |
| [The Inferno](https://scim.gg/inferno/) | Start from any of the 69 waves, including TzKal-Zuk |
| [Fortis Colosseum](https://scim.gg/colosseum/) | Start from any of the 12 waves, choose modifiers, and fight Sol Heredit |
| [Duke Sucellus](https://scim.gg/awakened-duke/) | Awakened mode, from the opening or a later phase |
| [The Leviathan](https://scim.gg/awakened-leviathan/) (Beta) | Awakened mode, from the opening or a later phase |
| [Vardorvis](https://scim.gg/awakened-vardorvis/) | Awakened mode, from the opening or a later phase |
| [The Whisperer](https://scim.gg/awakened-whisperer/) (Beta) | Awakened mode, from the opening, any of her specials or the enrage |
| [Zulrah](https://scim.gg/zulrah/) (Beta) | All four rotations |
| [Great Olm](https://scim.gg/olm/) (Beta) | All phases, at raid scales 1 to 7 |
| [General Graardor](https://scim.gg/bandos/) | Solo Graardor and his three sergeants |
| [Verzik Vitur](https://scim.gg/verzik/) (Beta) | Normal Mode for one to five players, from Phase 2, Phase 3, webs or enrage |
| [Sotetseg](https://scim.gg/sotetseg/) (Beta) | Normal Mode for one to five players, from a ranged or melee start, or the maze |
| [Xarpus](https://scim.gg/xarpus/) (Beta) | Normal Mode for one to five players, from the poison phase or enrage |
| [Tumeken's Warden](https://scim.gg/wardens/) (Beta) | Solo enrage with 1–9 rows left, at raid levels 0–600 |
| [Doom of Mokhaiotl](https://scim.gg/doom/) (Beta) | Delve 8 |

Beta encounters are still being developed. The [encounter notes](./docs/encounters/) document
the evidence behind each fight, known limitations, and mechanics that still need verification.

## Practice tools

- **Loadouts:** Start with an encounter preset or customize your equipment and inventory.
- **Practice settings:** Restart a fight, adjust encounter-specific mechanics, or enable
  infinite health, prayer, special attack, and run energy.
- **Lessons:** Watch an example, follow guided instructions, or drill a mechanic at full speed.
- **Replays:** Review a recording tick by tick and take over a compatible replay to try a
  different approach.
- **Plugins:** Customize tile markers, NPC highlights, prayer flicking aids, metronomes,
  inventory anti-drag, and more.

Settings and loadouts are saved in your browser's local storage. Replay recording and playback
are local. For lessons that pause for results, **Save replay** downloads a standalone HTML
file that shows the route tick by tick. Players can share that file directly.

## Getting started

You need Node.js 24 (recommended; minimum 22.13), npm, a browser with WebGL 2 support, and an
internet connection for the initial setup.

From the repository root:

```bash
npm ci
npm run setup
npm run dev
```

Open the Local URL printed by Vite, normally `http://127.0.0.1:5173`.

### Game assets

The repository does not include Jagex game assets. `npm run setup` downloads a pinned OSRS
game cache from the [OpenRS2 Archive](https://archive.openrs2.org/), fetches item icons and
health bars from RuneLite, and generates the sprites, fonts, maps, and trimmed cache the
simulator needs. These files are kept in git-ignored paths.

Run setup again if the development server or build reports missing or outdated assets.

```bash
npm run setup -- --check     # Check generated assets without downloading anything
npm run setup -- --offline   # Rebuild using previously downloaded assets
```

See [THIRD_PARTY_NOTICES.md](./THIRD_PARTY_NOTICES.md) for asset sources and licensing.

### Development commands

| Command | Description |
|---|---|
| `npm run dev` | Start the development server |
| `npm test` | Run the Vitest suite |
| `npm run typecheck` | Check TypeScript types |
| `npm run lint` | Run Biome lint checks |
| `npm run check` | Run Biome checks and write fixes |
| `npm run check:licenses` | Check dependency and vendored licenses |
| `npm run build` | Verify assets and licenses, build into `dist/`, and check the output |
| `npm run preview` | Preview the production build locally |

Tests that require unavailable game assets skip by default. Set `SCIM_REQUIRE_SETUP=1` to
make missing setup assets fail the suite. Some tests also require a separate, older game
cache; their skip messages explain how to obtain it.

In a Bash-compatible shell, `./dev --help` lists optional shortcuts, including `./dev harness`
for the [UI test harness](./docs/testing/ui-harness.md).

To host your own copy, serve the built `dist/` directory over HTTPS rather than exposing the
development server. Serve `sw.js`, which [offline play](./docs/architecture/offline-play.md) runs
on, without browser or CDN caching, even where other `.js` files are cached, and never rewrite a
missing file to `index.html`.

## Project structure

Scim.GG is written in TypeScript, with a React interface and a tick-based simulation engine.

| Directory | Responsibility |
|---|---|
| [`src/core/`](./src/core/) | Simulation engine, combat, movement, and shared rules |
| [`src/encounters/`](./src/encounters/) | Individual fights, their mechanics, and configuration |
| [`src/npcs/`](./src/npcs/) | NPC definitions and behavior |
| [`src/data/`](./src/data/) | Game data, equipment presets, and tile packs |
| [`src/components/`](./src/components/) and [`src/hooks/`](./src/hooks/) | User interface and application state |
| [`src/render/`](./src/render/) and [`src/audio/`](./src/audio/) | Rendering and sound |
| [`src/replay/`](./src/replay/) | Replay capture, formats, and clips |
| [`src/training/`](./src/training/) and [`src/tutorial/`](./src/tutorial/) | Practice lessons and guided tours |
| [`scripts/`](./scripts/) | Asset generation, data tooling, and build checks |
| [`docs/`](./docs/) | Architecture, mechanic research, design, and testing guides |

Start with the [architecture overview](./docs/architecture/README.md) to see how the simulation,
encounters, interface, and renderer fit together.

## Contributing

Issues and pull requests are welcome. Read [CONTRIBUTING.md](./CONTRIBUTING.md) before
making changes.

**Every mechanic needs evidence.** Follow the [evidence standard](./CONTRIBUTING.md#the-evidence-standard)
and [source rules](./CONTRIBUTING.md#source-rules). For a new or changed mechanic, open an
issue with your evidence and agree on the approach with a maintainer before implementing it.

Useful references:

- [Project guidelines](./AGENTS.md) and [detailed reference](./docs/agent-reference.md)
- [Encounter evidence and open questions](./docs/encounters/), including
  [unverified Sol Heredit behavior](./docs/encounters/sol-heredit-unverified.md)
- [Mechanic research](./docs/research/) and [sound synthesis](./docs/architecture/audio-synth.md)
- [Design system](./DESIGN.md) and [design guidelines](./docs/design/)
- [Testing guides](./docs/testing/) and [Docker sandbox](./docs/sandbox.md)

Use the sandbox when reviewing someone else's pull request. Report security vulnerabilities
privately as described in [SECURITY.md](./SECURITY.md).

## License

Scim.GG's own source code and documentation are licensed under the [MIT License](./LICENSE),
copyright Scim.GG contributors. Third-party material retains its own terms.

- **OSRS Wiki data:** Data derived from the [Old School RuneScape Wiki](https://oldschool.runescape.wiki/)
  is licensed under [CC BY-NC-SA 3.0](https://creativecommons.org/licenses/by-nc-sa/3.0/).
  Its attribution, non-commercial, and share-alike requirements apply.
- **Third-party code and binaries:** Adapted code, including parts of `src/rs/` from
  rs-map-viewer, and the bundled bzip2 binaries retain their respective licenses.
- **Game content and downloads:** Jagex game content and assets downloaded or generated by
  setup are not covered by this project's MIT license. RuneLite's health bar images are
  licensed under BSD-2-Clause.

See [THIRD_PARTY_NOTICES.md](./THIRD_PARTY_NOTICES.md) for the complete list of sources,
attributions, and terms.

RuneScape and Old School RuneScape are trademarks of Jagex Ltd. Scim.GG is an unofficial fan
project and is not affiliated with or endorsed by Jagex.

### If you build on this

Keep the copyright and permission notice in [LICENSE](./LICENSE) and comply with the applicable
third-party licenses. Publish your project under your own name, and please credit Scim.GG in
your README, for example:

> Based on [Scim.GG](https://github.com/scimgg/scimgg), an open-source OSRS combat simulator (MIT).
