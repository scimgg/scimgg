## What and why

<!-- One change per pull request. For a new or changed mechanic, or copied third-party code, link the issue with the maintainer's go-ahead. -->

Closes #

## Evidence

<!-- Mechanics only: where each number comes from (Wiki URL, video and timestamp, cache id, fixture and tick). Otherwise delete this section. -->

## Checks run

- [ ] `npm run typecheck`
- [ ] `npm test`
- [ ] `SCIM_REQUIRE_SETUP=1 npm test` (after `npm run setup`)
- [ ] `npm run build` (after `npm run setup`)

## Confirmations

- [ ] The encounter's facts, open questions and policy notes are updated, or this change does not affect them.
- [ ] Replay impact: engine bump / encounter bump (name) / none (why).
- [ ] No raw captures, game assets or personal data are included.
- [ ] I have the right to license this under MIT, and it follows the [source rules](https://github.com/scimgg/scimgg/blob/main/CONTRIBUTING.md#source-rules).
