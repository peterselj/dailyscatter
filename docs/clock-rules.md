# The database rules: who's in, privacy, and the clock

`firestore.rules` is published by hand: Firebase console → **Firestore Database** → **Rules**, paste the file, **Publish**. Anonymous sign-in must be on (**Authentication → Sign-in method → Anonymous**).

## Who's in

Each phone signs in quietly with an anonymous Firebase account (`js/auth.js`; no screen, no password) and joins once with the family code (`members/<account>`). The rules check the code themselves, against `familyHash()`, so nothing is readable or writable without it. The admin code, checked against `adminHash()`, makes a phone the admin: only the admin can fix scores or set the family list.

If a phone's storage is cleared, it gets a new account and asks for the code again, then the name, as on a new phone.

The WhatsApp poster and Sheabot join the same way on each run, with admin rights so they can read everyone's answers, and delete their temporary account afterwards. They need the two codes as secrets: `FAMILY_CODE` and `ADMIN_CODE` (GitHub secrets for the poster, Script Properties for Sheabot).

## Privacy

Since private answers, each day is stored as:

- `days/<id>`: who rolled it, challenges, "same as" merges, score fixes. Everyone in the family can read it.
- `days/<id>/deal/card`: the letter and categories. Readable once you've started your card (or the day is over).
- `days/<id>/cards/<player>`: when they started and finished. Everyone can read these ("waiting on…").
- `days/<id>/answers/<player>`: their answers. Readable by them, and by others once *their own* card is locked (done, or out of time), or the day is over.

Days played before this keep everything inside `days/<id>`, readable by the family and frozen. `js/daydoc.js` puts either layout into the same shape for the app.

Helper players (Kenny) are the exception: any family phone can play their card, so their answers are readable by the family at any time.

## The clock

- A card's start is stamped by the database (`serverStartedAt`). A phone can't set it, move it, or restart the clock.
- Answers change only until the timer runs out plus 3 minutes (slow networks, the last save after "Time's up"), and not at all after the card ends ("I'm done", or time's up: the app records `doneAt` either way).
- No changes after the day ends; cards can't be removed.
- Helper players have no timer and can skip, until the day ends.

## Checking it's live

`npm run doctor` reads the database without signing in. With these rules published it should be refused ("keeps out anyone who hasn't joined"). If it can read, the old rules are still up.

## Tests

- `npm test` checks that `firestore.rules` carries the same code hashes, helper player and special-card timers as `js/config.js` and `js/prompts.js`. Change a code or add a special card with `timerSeconds`? Update `firestore.rules` too, and publish it.
- `npm run test:rules` runs `tests/rules.test.mjs` against Google's Firestore emulator (needs Java; downloads the emulator the first time), with test codes swapped in. It also runs in CI.
