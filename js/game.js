// Game actions: everything that reads or writes the database.
import * as db from './db.js?v=202612090022';
import * as T from './time.js?v=202612090022';
import { promptsFor, swapRepeats, rollLetter, SPECIAL_CARDS, withSpecial, timerFor, promptCount, dayTheme, themeFor, FRIENDLY_LETTERS } from './prompts.js?v=202612090022';
import { flagKey, mergeKey, overrideKey, applyNames } from './scoring.js?v=202612090022';
import { ASSISTED_PLAYERS } from './config.js?v=202612090022';
import { PLAYTEST } from './mode.js?v=202612090022';
import { revealTime, stillPlaying } from './reveal.js?v=202612090022';
import { assembleDay, isOldLayout } from './daydoc.js?v=202612090022';
import { token, uid, JOINED } from './auth.js?v=202612090022';

// Playtest data lives in its own collections so it never mixes with real games.
const DAYS = PLAYTEST ? 'pt_days' : 'days';
const PLAYERS = PLAYTEST ? 'pt_players' : 'players';
const CLOCK = 'pt_meta/clock';
const FAMILY = PLAYTEST ? 'pt_meta/family' : 'meta/family';

// Cache of day documents: id -> data, or null if nobody has rolled that day.
export const days = {};

// Who this phone plays as, and whether it's the admin (set by the app).
let me = null;
let admin = false;
export function setIdentity({ pid = null, isAdmin = false } = {}) { me = pid; admin = isAdmin; }

// --- Joining: the family code, checked by the database (firestore.rules) ---
const memberPath = async () => { await token(); return `members/${uid()}`; };
const norm = (code) => String(code).trim().toLowerCase(); // as the app hashes it

/** Join with the family code; `pid` links this phone to the player it already is. */
export async function join(code, pid = null) {
  const data = { code: norm(code), at: Date.now() };
  if (pid) data.pid = pid;
  await db.setDoc(await memberPath(), data, { mask: Object.keys(data) });
  try { localStorage.setItem(JOINED, 'true'); } catch { /* private mode */ }
}
export const hasJoined = () => { try { return localStorage.getItem(JOINED) === 'true'; } catch { return false; } };

export async function linkPlayer(pid) {
  await db.setDoc(await memberPath(), { pid }, { mask: ['pid'] });
}

/** The admin code makes this phone the admin (checked by the database too). */
export async function becomeAdmin(code) {
  await db.setDoc(await memberPath(), { admin: true, adminCode: norm(code) }, { mask: ['admin', 'adminCode'] });
}

const dayPath = (id) => `${DAYS}/${id}`;

// Current display names (player id -> name). An admin can rename people; days
// are shown with these names whatever name the card was saved under.
export const names = {};

// Day documents exactly as the database sent them (before names and special
// rules are applied), so settled days can be kept on this phone.
const fetched = {};

function keep(id, data) {
  fetched[id] = data ? structuredClone(data) : null;
  days[id] = withSpecial(id, applyNames(data, names));
  return days[id];
}

// A day's letter and categories never change once rolled, so they're read once.
const deals = {};
const finalAnswers = {}; // day id -> pid -> answers that can no longer change
const optional = (p) => p.catch((e) => (e.status === 403 || e.status === 404 ? null : Promise.reject(e)));

// Whose answers this phone may read for a day, before asking (a refused read still costs one).
function seesAllAnswers(id, cards) {
  if (admin) return true;
  const mine = me && cards[me];
  return isRevealed(id) || !!mine?.doneAt;
}

/** Loads one day (either layout), with everyone's answers once this phone may see them. */
export async function loadDay(id) {
  const day = await db.getDoc(dayPath(id));
  if (!day || isOldLayout(day)) return keep(id, day);
  const base = dayPath(id);
  const [cardList, deal] = await Promise.all([
    db.listDocs(`${base}/cards`),
    deals[id] ? Promise.resolve(deals[id]) : optional(db.getDoc(`${base}/deal/card`)),
  ]);
  if (deal) deals[id] = deal;
  const cards = Object.fromEntries(cardList.map((d) => [d.id, d.data]));
  // Answers on a locked card (done, or the day is over) can't change, so they're read once.
  const final = (finalAnswers[id] ??= {});
  const answers = { ...final };
  const open = Object.keys(cards).filter((pid) => !final[pid]);
  // Everyone's (when you may see them), else only your own and helper players' (any
  // family phone can play those). A list costs one read per player, so when only a
  // few are still open, read those one by one.
  const mineToo = [me, ...ASSISTED_PLAYERS.map((p) => p.id)].filter((pid) => pid && open.includes(pid));
  const wanted = seesAllAnswers(id, cards) ? open : mineToo;
  if (wanted.length > 2 && wanted.length === open.length && Object.keys(final).length === 0) {
    for (const d of (await optional(db.listDocs(`${base}/answers`))) ?? []) answers[d.id] = d.data;
  } else {
    await Promise.all(wanted.map(async (pid) => { const a = await optional(db.getDoc(`${base}/answers/${pid}`)); if (a) answers[pid] = a; }));
  }
  const over = Date.now() > T.lockTime(id) + 5 * 60_000;
  for (const [pid, a] of Object.entries(answers)) if (cards[pid]?.doneAt || (over && !PLAYTEST)) final[pid] = a;
  return keep(id, assembleDay(day, { deal, cards, answers }));
}

// Loads a week's days up to `upTo`. With `onlyFresh`, days already cached are
// reused and only the listed ids are re-fetched (saves reads when polling).
export async function loadWeek(wid, upTo, { onlyFresh } = {}) {
  const ids = T.weekDays(wid).filter((id) => id <= upTo);
  const need = onlyFresh ? ids.filter((id) => !(id in days) || onlyFresh.includes(id)) : ids;
  await Promise.all(need.map(loadDay));
  return ids;
}

// --- History (every past day, for streaks, the hall of fame and Past weeks) ---
//
// The database charges for every document read, and listing all days reads every
// day ever played: that grew without limit. So days old enough to be settled are
// kept on this phone, and a visit only re-reads the recent ones.
//   - Days in the last FRESH_DAYS are always re-read: flags and admin fixes still change them.
//   - Everything is re-read from scratch once a month (or after a long time away),
//     which picks up the rare fix to an old day.
const FRESH_DAYS = 14;
const MAX_GAP_DAYS = 45;
const FULL_RELOAD_MS = 30 * 86_400_000;
const HISTORY_KEY = `ds.history.v1.${DAYS}`;
const RECENT_MS = 5 * 60_000; // within one visit, don't re-read history more than this often

function readHistory() {
  try {
    const h = JSON.parse(localStorage.getItem(HISTORY_KEY));
    return h && typeof h.through === 'string' && h.days && typeof h.days === 'object' ? h : null;
  } catch { return null; }
}

function saveHistory(through, fullAt) {
  const kept = {};
  for (const [id, data] of Object.entries(fetched)) if (id <= through && data) kept[id] = data;
  try { localStorage.setItem(HISTORY_KEY, JSON.stringify({ through, fullAt, days: kept })); } catch { /* full or private mode: just re-read next time */ }
}

function forgetHistory() {
  try { localStorage.removeItem(HISTORY_KEY); } catch { /* ignore */ }
}

let historyAt = 0;

/** Loads every day played so far. Returns the ids of days that have a document, sorted. */
export async function loadAllDays({ now = Date.now() } = {}) {
  const today = todayId();
  const through = T.addDays(today, -FRESH_DAYS - 1); // the newest day treated as settled
  if (now - historyAt > RECENT_MS) {
    const h = readHistory();
    const usable = h && now - (h.fullAt ?? 0) < FULL_RELOAD_MS && h.through <= today && h.through >= T.addDays(today, -MAX_GAP_DAYS);
    if (usable) {
      for (const [id, data] of Object.entries(h.days)) if (!(id in days)) keep(id, data);
      const recent = [];
      for (let d = T.addDays(h.through < through ? h.through : through, 1); d <= today; d = T.addDays(d, 1)) recent.push(d);
      await Promise.all(recent.map(loadDay));
      saveHistory(through, h.fullAt);
    } else {
      const list = await db.listDocs(DAYS);
      for (const { id, data } of list) if (isOldLayout(data)) keep(id, data);
      await Promise.all(list.filter(({ data }) => !isOldLayout(data)).map(({ id }) => loadDay(id)));
      saveHistory(through, now);
    }
    historyAt = now;
  }
  return Object.keys(days).filter((id) => days[id] && id <= today).sort();
}

export async function listPlayers() {
  const list = (await db.listDocs(PLAYERS)).map(({ id, data }) => ({ id, name: data.name || id }));
  for (const p of list) names[p.id] = p.name;
  for (const d of Object.values(days)) applyNames(d, names);
  return list;
}

export async function renamePlayer(id, name) {
  await db.setDoc(`${PLAYERS}/${id}`, { name }, { mask: ['name'] });
  names[id] = name;
  for (const d of Object.values(days)) applyNames(d, names);
}

export async function savePlayer(id, name) {
  await db.setDoc(`${PLAYERS}/${id}`, { name, lastSeen: Date.now() }, { mask: ['name', 'lastSeen'] });
}

// "Josh" -> "josh"; "Mary Ann" -> "maryann". Null if nothing usable.
export function playerId(name) {
  const id = String(name).normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase().replace(/[^a-z0-9]/g, '');
  if (!id) return null;
  return /^[a-z]/.test(id) ? id.slice(0, 24) : `p${id}`.slice(0, 24);
}

export const assistedById = (id) => ASSISTED_PLAYERS.find((p) => p.id === id) ?? null;

// First person of the day rolls the letter, as part of starting their card (the
// database only accepts a roll together with the roller's card). If two people
// roll at the same moment, the database accepts only the first; everyone gets that letter.
export async function rollFor(today, rollerName) {
  const wid = T.weekId(today);
  await loadWeek(wid, today);
  if (days[today]) return null; // already rolled
  const earlier = T.weekDays(wid).filter((d) => d !== today);
  const used = earlier.map((d) => days[d]?.letter).filter(Boolean);
  const special = SPECIAL_CARDS[today];
  const theme = dayTheme(today);
  const deal = {
    letter: special?.letter ?? theme?.letter ?? rollLetter(used, Math.random, theme ? FRIENDLY_LETTERS : undefined),
    prompts: special?.prompts?.length >= 5
      ? promptsFor(today, wid, T.weekdayIndex(today))
      : swapRepeats(promptsFor(today, wid, T.weekdayIndex(today)), earlier.flatMap((d) => days[d]?.prompts ?? []), today, themeFor(wid)?.prompts),
  };
  const day = { rolledBy: rollerName, rolledAt: Date.now() };
  const title = special?.title ?? theme?.title;
  if (title) { day.title = title; deal.title = title; }
  return { day, deal };
}

const rollWrites = (today, roll) => roll ? [
  { path: dayPath(today), data: roll.day, exists: false },
  { path: `${dayPath(today)}/deal/card`, data: roll.deal, exists: false },
] : [];

// Commit with a roll; if someone else rolled first, commit again without it.
async function commitMaybeRolling(today, roll, writes) {
  try {
    await db.commit([...rollWrites(today, roll), ...writes]);
  } catch (e) {
    if (!roll || e.status === 0 || e.status === 403) throw e;
    await db.commit(writes); // someone beat us to the roll
  }
}

// --- Time: real days close at midnight ET; playtest days close when someone taps Reveal.

let dayShift = 0; // playtest only: how many days "Next day" has moved us forward

export async function loadClock() {
  if (!PLAYTEST) return;
  dayShift = (await db.getDoc(CLOCK))?.dayShift ?? 0;
}

export function todayId() {
  return PLAYTEST ? T.addDays(T.dayId(), dayShift) : T.dayId();
}

// --- Family: who counts toward "everyone's done" (admin sets it in Settings).
// Results come out early once all of them have finished the day's card.
export let family = [];

export async function loadFamily() {
  const doc = await db.getDoc(FAMILY);
  family = (doc?.members ?? []).filter((id) => !assistedById(id));
  return family;
}

export async function saveFamily(members) {
  const clean = [...new Set(members)].filter((id) => !assistedById(id));
  await db.setDoc(FAMILY, { members: clean, updatedAt: Date.now() });
  family = clean;
}

export function waitingOn(dayId, now = Date.now()) {
  return stillPlaying(days[dayId], dayId, family, now);
}

export function lockAt(dayId) {
  let base;
  if (!PLAYTEST) base = T.lockTime(dayId);
  else if (dayId < todayId()) return -Infinity;
  else base = days[dayId]?.revealedAt ?? Infinity;
  return revealTime(days[dayId], dayId, family, base);
}

export function isRevealed(dayId, now = Date.now()) {
  return now >= lockAt(dayId);
}

export async function revealNow(dayId) {
  if (days[dayId]) await writeDay(dayId, { revealedAt: Date.now() }, ['revealedAt']);
}

export async function nextDay() {
  await loadClock();
  dayShift += 1;
  await db.setDoc(CLOCK, { dayShift });
}

export async function wipePlaytest() {
  if (!PLAYTEST) return;
  const list = await db.listDocs(DAYS);
  await Promise.all(list.map(async ({ id }) => {
    const cards = await db.listDocs(`${DAYS}/${id}/cards`);
    await Promise.all(cards.flatMap((c) => [db.deleteDoc(`${DAYS}/${id}/cards/${c.id}`), db.deleteDoc(`${DAYS}/${id}/answers/${c.id}`)]));
    await db.deleteDoc(`${DAYS}/${id}/deal/card`);
    await db.deleteDoc(`${DAYS}/${id}`);
  }));
  await db.deleteDoc(CLOCK);
  const posts = await db.listDocs('pt_posts');
  await Promise.all(posts.map(({ id }) => db.deleteDoc(`pt_posts/${id}`)));
  for (const k of Object.keys(days)) delete days[k];
  for (const k of Object.keys(fetched)) delete fetched[k];
  for (const k of Object.keys(deals)) delete deals[k];
  for (const k of Object.keys(finalAnswers)) delete finalAnswers[k];
  forgetHistory();
  historyAt = 0;
  dayShift = 0;
}

export function deadline(card, dayId) {
  const lock = lockAt(dayId);
  if (!card?.startedAt) return lock;
  if (card.assisted) return lock;
  return Math.min(card.startedAt + timerFor(dayId) * 1000, lock, card.doneAt ?? Infinity);
}

export function cardOpen(card, dayId, now = Date.now()) {
  return !!card?.startedAt && !card.skipped && now < deadline(card, dayId);
}

const cardPath = (dayId, pid) => `${dayPath(dayId)}/cards/${pid}`;
const answersPath = (dayId, pid) => `${dayPath(dayId)}/answers/${pid}`;

// Starts (or resumes) a player's card, rolling the day first if nobody has. Returns the card.
export async function startCard(today, pid, name, { assisted = false, delayMs = 0, rollerName = name } = {}) {
  const day = await loadDay(today);
  const existing = day?.cards?.[pid];
  if (existing?.startedAt && !existing.skipped) return existing;
  const roll = day ? null : await rollFor(today, rollerName);
  const now = Date.now();
  const card = { name, startedAt: now + delayMs, updatedAt: now, skipped: false };
  if (assisted) card.assisted = true;
  const answers = existing?.answers?.length ? existing.answers : Array(promptCount(today)).fill('');
  // Timed cards: the database stamps the start itself (serverStartedAt), and
  // firestore.rules times the card from that, not from the phone's clock.
  await commitMaybeRolling(today, roll, [
    assisted
      ? { path: cardPath(today, pid), data: card }
      : { path: cardPath(today, pid), data: card, exists: false, serverTime: ['serverStartedAt'] },
    { path: answersPath(today, pid), data: { answers, updatedAt: now } },
  ]);
  await loadDay(today);
  return { ...card, answers };
}

/** Saves answers and/or card fields (doneAt, skipped, ...). */
export async function saveCardFields(dayId, pid, fields) {
  const now = Date.now();
  const { answers, ...rest } = fields;
  const writes = [];
  if (answers) writes.push({ path: answersPath(dayId, pid), data: { answers, updatedAt: now } });
  const cardFields = { ...rest, updatedAt: now };
  writes.push({ path: cardPath(dayId, pid), data: cardFields, mask: Object.keys(cardFields), exists: true });
  await db.commit(writes);
  const card = days[dayId]?.cards?.[pid];
  if (card) Object.assign(card, fields, { updatedAt: now });
}

export async function setSkipped(today, pid, name, skipped, { rollerName = name } = {}) {
  const day = await loadDay(today);
  if (day?.cards?.[pid]) return saveCardFields(today, pid, { skipped });
  const roll = day ? null : await rollFor(today, rollerName);
  await commitMaybeRolling(today, roll, [
    { path: cardPath(today, pid), data: { name, assisted: true, skipped, updatedAt: Date.now() } },
  ]);
  await loadDay(today);
}

// --- Review: flags, "same as" merges, admin overrides ----------------------

export async function setFlag(dayId, target, idx, by, on) {
  const k = flagKey(target, idx, by);
  await writeDay(dayId, on ? { flags: { [k]: { target, idx, by, at: Date.now() } } } : {}, [`flags.${k}`]);
}

export async function clearFlags(dayId, target, idx) {
  const keys = Object.keys(days[dayId]?.flags ?? {}).filter((k) => k.startsWith(`${target}__${idx}__`));
  if (keys.length) await writeDay(dayId, {}, keys.map((k) => `flags.${k}`));
}

export async function suggestMerge(dayId, idx, a, b, by, confirmed) {
  const k = mergeKey(idx, a, b);
  const [x, y] = [a, b].sort();
  await writeDay(dayId, { merges: { [k]: { idx, a: x, b: y, by, confirmed, at: Date.now() } } }, [`merges.${k}`]);
}

export async function confirmMerge(dayId, key) {
  await writeDay(dayId, { merges: { [key]: { confirmed: true } } }, [`merges.${key}.confirmed`]);
}

export async function removeMerge(dayId, key) {
  await writeDay(dayId, {}, [`merges.${key}`]);
}

export async function setOverride(dayId, target, idx, points, by) {
  const k = overrideKey(target, idx);
  await writeDay(dayId, points === null ? {} : { overrides: { [k]: { target, idx, points, by, at: Date.now() } } }, [`overrides.${k}`]);
}

async function writeDay(dayId, data, mask) {
  const doc = await db.setDoc(dayPath(dayId), data, { mask, exists: true });
  if (isOldLayout(doc)) return keep(dayId, doc);
  // New layout: the day document holds only flags, merges and fixes; keep the rest.
  return keep(dayId, { ...structuredClone(fetched[dayId] ?? {}), ...doc });
}
