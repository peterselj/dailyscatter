// One day, in the shape the app has always used ({ letter, prompts, cards:
// { pid: { ...card, answers } }, flags, merges, overrides }), from either layout:
//   - days played before private answers: everything inside days/<id>;
//   - since: days/<id> (who rolled, flags, merges, score fixes), plus
//     days/<id>/deal/card (letter, prompts), days/<id>/cards/<pid> (start and
//     finish times) and days/<id>/answers/<pid> (answers, private until your own
//     card is locked or the day is over).
// Pure: shared by the app and the WhatsApp posting job.

/** True for a day document in the old layout (letter and cards inside). */
export const isOldLayout = (day) => !!day && typeof day.letter === 'string';

/**
 * @param {object|null} day      days/<id>
 * @param {object} parts
 * @param {object|null} parts.deal     deal/card, or null if it couldn't be read yet (before you start)
 * @param {object} parts.cards         pid -> card
 * @param {object} parts.answers       pid -> { answers }; missing ones are private (not yet visible)
 */
export function assembleDay(day, { deal = null, cards = {}, answers = {} } = {}) {
  if (!day) return null;
  if (isOldLayout(day)) { const { editing, ...rest } = day; return rest; }
  const out = { ...day };
  if (deal) {
    out.letter = deal.letter;
    out.prompts = deal.prompts;
    if (deal.title && !out.title) out.title = deal.title;
  } else {
    out.sealed = true; // rolled, but the letter shows only after you start
  }
  out.cards = {};
  for (const [pid, card] of Object.entries(cards)) {
    out.cards[pid] = { ...card, answers: answers[pid]?.answers ?? [] };
    if (!answers[pid]) out.cards[pid].hidden = true;
  }
  return out;
}
