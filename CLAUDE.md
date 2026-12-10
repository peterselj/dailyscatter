# dailyscatter

A daily category game for one family, played on phones. A static site on GitHub Pages with no build step and no dependencies, talking to Firestore over REST.

The players are family members on iPhones, some of them not technical, one playing through a helper (`kenny.html`). Rule 1 applies to every screen: no new steps, logins, banners or redirects.

## This repo's instruments

- `npm test`: unit tests for scoring, stats and history (`node --test`). Scoring and stats are pure functions, so a bug there gets a failing test first.
- `npm run test:rules`: Firestore rules against the emulator. Run it for any change to `firestore.rules`.
- `npm run test:live`: the real page on the real clock against the Firestore and Auth emulators, with the real rules (join, play, privacy). Run it for any change to sign-in, `js/db.js` or the rules.
- `npm run e2e` and `npm run devices`: Playwright runs of the real page at phone sizes. Use them for any UI change; a passing unit test does not show the page works.
- `npm run check`: unit tests, e2e, devices and the poster in one go.
- `npm run stamp`: bumps the cache stamp. CI fails if it was forgotten.

## Primary sources (start here, not from summaries)

- The day documents themselves: `days/YYYY-MM-DD` (flags, merges, overrides) with `deal/card` (letter, prompts), `cards/<id>` (timing) and `answers/<id>`; days before private answers keep everything inside `days/YYYY-MM-DD`. `js/daydoc.js` reads both; `docs/clock-rules.md` explains who can read what. Reading them needs a signed-in member (or the emulator's owner token). Scores are never stored, so recompute them from the answers.
- The live site's response headers and served files, fetched with a cache-buster. GitHub Pages caches for 10 minutes, so "deployed" is not "live on phones".
- `js/config.js` for every setting specific to this family's copy.

## Outside judge

After a merge, wait for the Pages workflow, then fetch the live page and check for a string from this change. For UI, give the owner a phone URL before offering to merge.

## Manual production steps

Publishing `firestore.rules` is a manual step in the Firebase console. If a change needs it, say so first in the PR body.

## Working rules

- Open a PR when a branch is ready. Never merge unasked: a merge to `main` deploys to the public site.
- The working protocol and `/deepen <request>` come from the owner's `ambitious` Claude Code plugin, which loads at session start on the owner's computer. This repo no longer keeps its own copy, so cloud sessions run without it.
