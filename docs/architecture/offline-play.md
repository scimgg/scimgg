# Offline play

Settings → Offline → Play offline keeps the whole game on the player's device. It is off by default, and until it is turned on no service worker is registered and nothing extra is downloaded.

The copy is the whole app, not only what was opened before: every encounter is in the one script and the one game cache, and every image is included. Only links to other sites need internet.

## Pieces

- [`scripts/build-offline.ts`](../../scripts/build-offline.ts) is the last step of `npm run build`. It packs the thousands of small files into a few under `dist/assets/offline/`, then writes `dist/sw.js` with an index of every file and its SHA-256.
- [`offlineFiles.ts`](../../src/offline/offlineFiles.ts) defines the index, the pack format and which file goes in which pack. The build and the service worker share it.
- [`offlineStore.ts`](../../src/offline/offlineStore.ts) downloads, serves and prunes the copy; [`serviceWorker.ts`](../../src/offline/serviceWorker.ts) connects it to the browser's events.
- [`offlineMode.ts`](../../src/offline/offlineMode.ts) is the switch. The service worker's registration is the setting; nothing else records it.
- [`offline-reset.html`](../../public/offline-reset.html) is the recovery page (see [When the game does not open](#when-the-game-does-not-open)).
- [`check-offline-play.mts`](../../scripts/check-offline-play.mts) tries all of it in a real browser (see [Checking it](#checking-it)).

A development server has no `sw.js`, so the setting is disabled there. Use `npm run build` and `npm run preview`.

## What an update downloads

Files are stored by content hash in one cache that every version shares, so a release downloads only hashes that are not stored yet:

| Change | Downloaded |
|---|---|
| Code only | The script, usually the stylesheet, and the small `shell` pack (the pages and manifests) |
| An item icon | That icon's pack: icons are split by item id |
| An interface sprite | The `interface` pack |
| The game cache | `cache.pack`, whose hash changes only when its contents do |

Turning it on copies the game cache the page already keeps in IndexedDB instead of downloading it again, if that copy still matches its published hash. The two copies are separate, so the game cache takes its size twice. An interrupted update keeps the files that finished and continues from there. A first download that failed can be continued in the same window; the next time the app starts with offline play off, it deletes what is left (`deleteLeftovers`), since no later worker would. Turning it off during the copy or the download removes what was written: turning on and off run one at a time (`oneAtATime`).

## How a version takes over

A version is served whole. The new worker downloads in the background while the running one keeps serving its own files. Once everything is stored it waits, and takes over in one of two ways:

- Every Scim.GG window is closed. The next one opens the new version.
- The player presses Reload in the update toast or Settings.

It then deletes the files only the old version used, so it must not take over while another window runs that version. Reload is therefore refused while other windows are open, popouts included: the toast and Settings say to close them first, and the button can be pressed again. The waiting worker decides this, because only it can see every window. An ordinary browser reload, a second tab or a popout opens the running version and changes nothing.

The browser looks for a new version on each page load, and the page asks again every 15 minutes (`UPDATE_CHECK_MS`). It keeps asking while a version waits, so a corrected release or a withdrawal replaces a bad one in a window left open. A check fetches only `sw.js`, a few KB, or nothing but headers when the host supports ETags. [`UpdateToast`](../../src/components/UpdateToast.tsx) says when one is downloaded. It waits for the fight or replay on screen to end, and shows only with offline play on.

The running version always answers first, so a player with offline play on sees a release only once it has taken over.

## Repair

- **Missing files.** Each time the app starts, it asks the running worker to compare what is stored with its index and download what is gone. When nothing is, this needs no network and shows nothing. Settings says "Ready" only after this check, and shows the download or its failure otherwise.
- **Damaged files.** The worker checks a file against its hash each time it serves it, and a pack once when it opens it. A copy that is missing or wrong is downloaded again, stored and served. When no good copy can be had, a page is fetched from the network, and any other file is answered with an error, never with unchecked bytes: a script that fails to load brings up [the way out](#when-the-game-does-not-open), and a blank one would not. This is done when a file is read, not at startup, so "Ready" means every file is there, not that each was checked.
- **A damaged game cache.** The one file the worker does not check, because it is 10 MB and the game checks it against the published hash. On a mismatch the game asks once more with `retry` in the URL. The worker never answers that from its stored copy: it passes on a fresh download, and stores it in place of the old copy if its hash is right.
- **A game cache of another version.** A request whose `?v=` is not this version's hash goes to the network.
- **A worker that stops.** The page gives up on a repair after five minutes without word from the worker, or when the worker is replaced. Turning offline play on again continues where it stopped.

A window that becomes visible again checks that offline play was not turned off in another one.

## When the game does not open

A version that crashes at startup stays blank through any number of refreshes, even with the corrected release downloaded: a refresh does not update, and the toast and Settings are part of the game. `/offline-reset.html` is the way out. It is a standalone page that always comes from the network. Its button removes the worker and the stored files and opens the game from the network; settings and other saved data stay, and nothing happens before the press. Players reach it from:

- **The loading screen's error**, when a worker answers for the page. That screen covers Settings.
- **A message in place of the blank page.** A small inline script in [`index.html`](../../index.html) shows it one second after the page's script fails to load or throws, if a worker answers for the page and nothing is on screen. If the game does start after all, it replaces the message. Any other error, and any page without a worker, shows nothing.
- **A link you give them.** It works whatever the stored version does.

Neither inline script has comments, since a host's release checks may refuse them. A host whose Content-Security-Policy forbids inline scripts has to allow these two by hash.

## Pages, and paths of the server's own

A route opens its own page when the build has one (`/yama` opens `yama/index.html`), and the game's page otherwise. Every `.html` file is in the `shell` pack.

So a page or API the build does not contain would open as the game. Name such paths when building, as often as needed:

```
npm run build -- --network-only /api --network-only /status --network-only /assets/admin-
```

Any path that starts with the prefix is left to the server: the build does not store it, and the worker never answers for it. Matching is plain text, so `/api` also covers `/apiary`, one file can be named in full, and `/assets/admin-` covers the chunks with that name. Leave off a final slash, or `/status` itself still opens the game. The recovery page is always included.

## Hosting

- Serve `sw.js` as JavaScript, and make sure neither browsers nor a CDN cache it. A host that gives all `.js` files a long or immutable cache lifetime **must** exempt `/sw.js`, by exact match: `Cache-Control: no-cache`, and no CDN caching. Otherwise players stay on their first version, and withdrawing cannot reach them. The page registers it with `updateViaCache: 'none'`, but that skips only the browser's own cache, not a CDN's.
- Publish a release's other files before its `sw.js`. A browser that finds the new `sw.js` first downloads files that are not there yet, and the update fails until its next check.
- Add any page or file of your own to `dist/` before `scripts/build-offline.ts` runs, or name it with [`--network-only`](#pages-and-paths-of-the-servers-own). The build stops at a file type it has no content type for. A page that is neither listed nor named opens as the game.
- Serve `/offline-reset.html` from every release, without long caching. The page sends players to `/`, so do not cache that for long either.
- Headers your host adds are not kept on stored files. The worker sends its own: `nosniff`, a `same-origin` referrer and resource policy, and `frame-ancestors 'self'` on pages. Repeat anything else a page depends on in a `<meta>` tag.
- Everything else is checked against its hash, so a wrong copy is refused rather than stored.

### Going back to an earlier release

A release that has its own `sw.js` can be published again like any other: players get it as an update. One from before offline play has no `sw.js`, and publishing it does not remove the worker: players with offline play on stay on the version they have. Publish the withdrawing `sw.js` with it.

### Withdrawing it

Deleting `sw.js` leaves players on their stored version for good. What removes offline play is a `sw.js` that takes over at once, deletes the stored files and unregisters itself.

**In an emergency**, publish that file by itself, over any release:

1. `npx tsx scripts/build-offline.ts --withdraw <directory>` writes it as `<directory>/sw.js`, and `npx tsx scripts/check-offline-play.mts --withdrawn <directory>` checks that it removes an installation. Neither needs a build.
2. Publish it as `/sw.js` right away. Nothing else has to change.
3. Purge `/sw.js` from any CDN, then request the public URL and check that it is the new file.
4. Keep it through every later release and rollback: a build writes a normal `sw.js` unless it is run as `npm run build -- --withdraw`.
5. Remove the setting in the next release, as below. Until then, a player who turns it on installs the withdrawing worker, which removes itself; Chromium reports that as a failed download.

**As a planned removal**, in one release:

1. Remove the setting and the toast: `OfflineSettings`, `UpdateToast`, and the Offline entries in [`entries.ts`](../../src/settingsSearch/entries.ts).
2. Build it with `npm run build -- --withdraw`, and run `npx tsx scripts/check-offline-play.mts --withdrawn`.
3. Publish the other files first, and `sw.js` last.
4. Do the same for every later release. A player who returns after a year still has the old worker. Changing the last step of `npm run build` in `package.json`, and the test in `build-offline.test.ts` that expects it, makes that permanent.

Either way, a returning player opens the stored version once more. The browser then finds the replacement, and the next load comes from the network.

## Checking it

```
npx tsx scripts/check-offline-play.mts [dist]
npx tsx scripts/check-offline-play.mts --withdrawn [dist]
```

Both need Playwright's Chromium (`npx playwright install chromium`), exit 1 when a scenario fails, and can gate a release. The build is served on loopback, and the browser can reach no other host.

The first takes a few minutes. It makes later releases from the finished build and covers what Vitest cannot: two windows, updates and corrected updates, damaged and deleted files, playing without a connection, a version that cannot start and the recovery page, network-only paths, and withdrawing. Run it after changing `src/offline/`. The second checks only that the directory's `sw.js` removes an existing installation, for a release that withdraws offline play.

Neither is part of `npm test` or CI.

## Design choices

- **Off by default.** Most visits are online, and the copy takes about 20 MB more storage.
- **One cache keyed by content hash**, not one per version, so a small release never downloads the game cache or unchanged images again.
- **Images are packed.** In a prototype, storing about 7,200 images separately took 17 to 20 seconds to install, against about 1 second packed. Item icons are split by id so that one new icon does not replace every pack.
- **`sw.js` has a fixed name.** The stored page would only ever know an old hashed name, and would never find the next version. The hashes of the other files are inside it, so any change to them changes it.
- **`sw.js` is small.** It leaves out the app's polyfills and every URL it can work out from a name and hash.
- **A reload does not update.** The worker could treat a page load as the moment to switch, but cannot tell a reload from a new popout, and switching then deletes files the first window still needs.
- **A version is served whole** instead of mixing stored and fresh files, so the script, images and game cache always match.
- **The toast waits for the fight to end.** Over a fight it could take a click meant for the game, and reloading would end the fight.
- **No service worker library.** What is needed is small, and common precaching tools store every file separately.
