// The prompt pool, letters, and how a day's card is chosen.
//
import { TIMER_SECONDS } from './config.js?v=202612090022';

// To add a special card (a birthday, a holiday), add an entry to SPECIAL_CARDS
// keyed by date. Give it 5 prompts (or more for a long card, see below);
// `letter` is optional (if left out, the first person to open the app that day
// rolls one as usual). The first 5 prompts and the letter are saved when the
// day is rolled, so changes to them after that don't apply.
//
// Optional extras (worked out on every phone from this file, never saved, so
// they can be changed any time, even after the day is played):
//   prompts:  more than 5 makes a long card. The database only holds 5 (see
//             firestore.rules), so prompts 6 and up are added from this file.
//   timerSeconds: the clock for that day (default TIMER_SECONDS).
//   letters:  more than one letter, e.g. ['M', 'L']: a word starting with any of
//             them counts. `letter` must be the first one.
//   dupesOk:  matching answers aren't struck, and you can use the same answer
//             more than once on your own card.
//   bonus:    { points, players: [player ids] } added to those players' total
//             for the day (only if they play). It counts toward the day and the
//             week, but not toward "best day" or "average" in the hall of fame.
//   bonusLabel: how the bonus is shown, e.g. 'Birthday bonus'.
//   note:     a line shown on the card before and while you play.
//   theme:    a color theme for the whole app on that day (see css/styles.css,
//             [data-theme=...]). Currently: 'babyblue'.

export const SPECIAL_CARDS = {
  '2026-11-22': {
    title: 'Happy birthday, Lois! 🎂',
    letter: 'M',
    letters: ['M', 'L'],
    dupesOk: true,
    theme: 'babyblue',
    note: 'It’s Lois’s birthday! Any word starting with M or L counts, and duplicate answers are OK for this one.',
    timerSeconds: 360,
    prompts: [
      'Who is the world’s greatest superhero',
      'Who is loved by everyone',
      'Who gives the best hugs',
      'Who gives Shea the best belly scratches',
      'Who is always right (just ask her)',
      'Whose favorite thing at the diner is French toast',
      'Who has the best laugh',
      'Who makes the best lasagna',
      'Who would win a gold medal in worrying',
      'Who you call first with good news',
      'Who is amazing at canasta',
      'Who always knows exactly what to say',
      'Who deserves breakfast in bed',
      'Who deserves a parade',
      'Who taught you everything you know',
      'Who gets the biggest slice of cake',
      'Who loves you endlessly and unconditionally',
      'Who is the birthday girl',
    ],
    bonus: { points: 10000, players: ['lois', 'lowey'] },
    bonusLabel: 'Birthday bonus',
  },
  // '2026-12-25': {
  //   title: 'Merry Christmas!',
  //   prompts: ['Things on a Christmas tree', 'Christmas movies', 'Gifts you would love to get', 'Holiday foods', 'Reindeer names (real or made up)'],
  //   letter: 'S',
  // },
};

// Theme weeks: every 4th week (Monday to Sunday) has a theme, starting with
// THEMES_START. Two kinds, in THEMES below, played in order:
//   prompts: 35 categories on one subject, dealt 5 a day in the order written.
//            The normal list pauses that week, so nothing in it is skipped.
//   letter:  the same letter every day (pick from FRIENDLY_LETTERS); the
//            categories are the normal ones.
// Every theme week rolls its letters from FRIENDLY_LETTERS only. Once the list
// runs out, theme weeks become letter weeks, cycling through FRIENDLY_LETTERS,
// until more themes are added at the end. A theme's prompts are saved day by
// day as they're played, so edit only weeks that haven't started. Never remove,
// reorder or swap the kind of a theme whose week has started: the normal list
// counts past themed weeks, and changing them shifts every later week. Only
// add new themes at the end.
// Themed prompts must not also be in PROMPTS (the test checks), or they would
// come up again in the weeks around the theme.
// A good themed category still works for almost any letter: "Something you
// throw", not "An NFL team".
export const THEMES_START = '2026-12-14'; // a Monday
const THEME_EVERY = 4; // weeks
export const FRIENDLY_LETTERS = 'BCDMPST'.split('');

export const THEMES = [
  { // 2026-12-14
    title: 'Sports week',
    note: 'Sports week! Every category this week is about sports.',
    prompts: [
      'A sport played with a ball', 'A cheer or chant', 'Something that makes you sore', 'Something in a locker room', 'A reason a game gets cancelled',
      'Something in a sporting goods store', 'Something sold at a stadium', "An athlete you'd want on your team", 'Something a referee does', 'A team mascot (real or made up)',
      'A gym exercise or move', 'A city with a pro team', 'Something you do to warm up', 'A sports injury', 'Something on a scoreboard',
      "Something you'd see at the Olympics", 'Something at a baseball game', 'A nickname for a player', 'Something at a tailgate', 'Something that has a net',
      'Something you win', 'Something you get a trophy for', 'Something a coach would say', 'A sports movie', 'Something sweaty',
      'Something on a ski slope', 'Something in a gym bag', 'A way to lose a game', 'Something a fan wears', 'A famous coach or manager',
      'Something at a pool', 'Something you do at halftime', 'A word for winning big', 'Something you throw', 'Something at a bowling alley',
    ],
  },
  { // 2027-01-11
    title: 'Wildlife week',
    note: 'Wildlife week! Every category this week is about animals and the outdoors.',
    prompts: [
      'A wild animal', 'Something living in a forest', 'A sound an animal makes', 'Something with stripes or spots', 'Something an animal eats',
      'A word to describe a bird', 'Something that lives in a lake or river', 'Something a zookeeper does', "An animal you'd run away from", 'A place animals live',
      'Something with a shell', 'Something that crawls', 'Something with feathers', 'A word to describe a cat', "Something you'd see on a safari",
      "A sound you'd hear on a farm", 'An animal in a movie', 'A name for a goldfish', 'A national park or wild place', 'An animal that would win a fight',
      "Something you'd see snorkeling", "Something that's poisonous or venomous", 'A word to describe a dog', 'Something you need to go camping', 'An animal on a sports logo',
      'Something slimy', 'Something you pack for a hike', 'A cartoon animal', 'Something with claws, horns or antlers', "An animal that's fast",
      "Something you'd see at an aquarium", 'Something at a pet store', 'Something furry', 'Something in a backyard', "An animal you'd want to be",
    ],
  },
  { // 2027-02-08
    title: 'Winter week',
    note: 'Winter week! Every category this week is about the cold months.',
    prompts: [
      'Something frozen', 'Something you put on before going outside', 'A word to describe snow', 'A warm dessert', 'A hot drink',
      'A winter sport', 'Something you do when it snows', 'Something made of ice', 'Something at a ski lodge', 'A reason to stay inside',
      'Something you light', 'Something in a coat pocket', 'A soup or stew', "Something that's fluffy", "Something you'd find at a cabin",
      'Something you do by the fire', 'Something slippery', "Something that's white", 'Something you shovel or scrape', 'A cozy movie',
      'Something warm', 'Something you pack for a ski trip', "Something you'd see in a snowstorm", 'Something in a slow cooker', 'A place to go in winter',
      'Something you do when the power goes out', 'Something you do when you have a cold', 'A game for a snow day', 'Something knitted', 'Something at an ice rink',
      'Something that sparkles', 'A sound you hear in winter', 'A cozy place in your house', "Something you'd find in a mudroom", 'A sign spring is coming',
    ],
  },
  { // 2027-03-08
    title: 'D week',
    note: 'D week! Every card this week starts with D.',
    letter: 'D',
  },
];

// The theme for a week (by its Monday), or null.
export function themeFor(weekId) {
  const days = Math.round((Date.parse(`${weekId}T12:00:00Z`) - Date.parse(`${THEMES_START}T12:00:00Z`)) / 86400e3);
  const weeks = days / 7;
  if (!(weeks >= 0) || weeks % THEME_EVERY) return null;
  const n = weeks / THEME_EVERY;
  if (n < THEMES.length) return THEMES[n];
  const done = THEMES.map((t) => t.letter).filter(Boolean);
  const order = [...FRIENDLY_LETTERS.filter((l) => !done.includes(l)), ...FRIENDLY_LETTERS.filter((l) => done.includes(l))];
  const letter = order[(n - THEMES.length) % order.length];
  return { title: `${letter} week`, note: `${letter} week! Every card this week starts with ${letter}.`, letter };
}

// The theme for the week a day is in, unless a special card has that day.
export function dayTheme(dayId) {
  if (SPECIAL_CARDS[dayId]) return null;
  const d = new Date(`${dayId}T12:00:00Z`);
  d.setUTCDate(d.getUTCDate() - ((d.getUTCDay() + 6) % 7));
  return themeFor(d.toISOString().slice(0, 10));
}

// How many categories and how many seconds a day's card has.
export const promptCount = (dayId) => Math.max(5, SPECIAL_CARDS[dayId]?.prompts?.length ?? 5);
export const timerFor = (dayId) => SPECIAL_CARDS[dayId]?.timerSeconds ?? TIMER_SECONDS;

// The rules a special card changes, for a day id. Scoring reads these from
// day.special (see withSpecial); the database never stores them.
export function specialRules(dayId) {
  const c = SPECIAL_CARDS[dayId];
  if (!c) { const t = dayTheme(dayId); return t ? { note: t.note } : null; }
  const { letters, dupesOk, bonus, bonusLabel, note, theme } = c;
  if (!letters && !dupesOk && !bonus && !note && !theme) return null;
  return { letters, dupesOk: !!dupesOk, bonus, bonusLabel, note, theme };
}

// Attaches a special card's rules to a loaded day document (in memory only),
// and fills in a long card's prompts past the 5 the database holds.
// Returns the day.
export function withSpecial(dayId, day) {
  if (!day) return day;
  const rules = specialRules(dayId);
  if (rules) day.special = rules; else delete day.special;
  const all = SPECIAL_CARDS[dayId]?.prompts ?? [];
  const saved = day.prompts ?? [];
  if (all.length > 5 && saved.length === 5 && saved.every((p, i) => p === all[i])) day.prompts = all.slice();
  return day;
}

// "M", or "M/L" (short, for the letter tile) and "M or L" (for sentences).
export const letterShort = (day) => (day?.special?.letters ?? [day?.letter ?? '']).join('/');
export const letterWords = (day) => {
  const l = day?.special?.letters ?? [day?.letter ?? ''];
  return l.length < 2 ? l[0] : `${l.slice(0, -1).join(', ')} or ${l[l.length - 1]}`;
};

// Hard letters are left out on purpose.
export const LETTERS = 'ABCDEFGHIJKLMNOPRSTW'.split('');

// What makes a good category: lots of possible answers for any letter, quick to
// read, and room for a funny or debatable answer. Nothing that needs special
// knowledge (one sport, one band, one cuisine) or fights the letter (rhymes,
// word endings). Many are classics from the board game and popular fan lists.
export const PROMPTS = [
  // Food & drink
  'A fruit', 'A vegetable', 'Something you put on a sandwich', 'A breakfast food', 'A pizza topping',
  'A dessert', 'A type of cheese', 'A cereal', 'A candy', 'Something you grill',
  'A soup', 'A spice or herb', 'Something in a salad', 'A snack food', 'A drink you order at a bar',
  'A non-alcoholic drink', 'A food at a ballpark', 'A Thanksgiving dish', 'A pasta or noodle dish', 'A crunchy food',
  'Something you dip', 'A restaurant', 'A sandwich', 'Something you bake', 'A flavor of ice cream',
  'A junk food', 'Something in a picnic basket', 'A sticky food', 'A diner menu item', 'A bread or pastry',
  'A fish or seafood', 'A food you eat with your hands', 'A spicy food', 'A food you eat raw', 'A beer, wine or cocktail',
  'A food you hated as a kid', 'Something in the fridge', 'A condiment or sauce', 'A comfort food', 'Something on a kids\' menu',
  'A food that goes bad fast', 'Something you would never eat', 'A food that is green',

  // Animals & nature
  'An animal', 'A bird', 'A dog breed', 'A sea creature', 'An insect or bug',
  'Something at the zoo', 'A farm animal', 'A flower or plant', 'A tree', 'A reptile or amphibian',
  'A famous animal (real or fictional)', 'Something you find in the woods', 'A body of water', 'A type of weather', 'Something in the sky',
  'Something you find at the beach', 'A name for a pet', 'Something that grows', 'A rock, mineral or gem', 'Something that stings or bites',
  'Something with wings', 'Something with a tail', 'Something with spots or stripes', 'An animal you would not want as a pet', 'Something in outer space',
  'Something found in the ocean', 'A natural disaster',

  // Places
  'A U.S. state', 'A country', 'A U.S. city', 'A world capital', 'A vacation spot',
  'A college or university', 'Something in a hospital', 'A street name', 'A tourist attraction', 'A store',
  'A room or part of a house', 'Something in a classroom', 'An island', 'Something in an airport', 'A place you would not want to be stuck',
  'A place to go on a date', 'Somewhere you wait in line', 'Something at an amusement park', 'A place you need a ticket for', 'Something in a hotel',
  'A foreign city', 'A place in Europe', 'Something on a map', 'A place to hide', 'A place kids love',
  'Something in a park', 'A place that is always crowded', 'A place to be alone', 'Something in an office', 'Something at a gas station',

  // People
  'A famous person', 'A boy\'s name', 'A girl\'s name', 'A baseball player', 'A football player',
  'A basketball player', 'A president or politician', 'A singer', 'A band or musical group', 'An actor or actress',
  'A cartoon character', 'A superhero', 'A villain or monster', 'A famous athlete (any sport)', 'An author',
  'A comedian', 'A TV star', 'A historical figure', 'A character in a children\'s book', 'A Disney character',
  'A famous duo or trio', 'A fictional character', 'A nickname', 'A job or occupation', 'Someone you might call for help',
  'A relative (aunt, cousin...)', 'Someone in uniform', 'A title people can have (Dr., Captain...)', 'A notorious person', 'A name from the Bible',
  'A term of endearment', 'A personality trait', 'A bad job to have', 'A world leader', 'A famous artist or musician',
  'Someone you would invite to dinner', 'A name that is out of style',

  // Entertainment
  'A movie', 'A TV show', 'A song title', 'A Broadway musical or play', 'A board game',
  'A card game', 'A video game', 'A book title', 'A kids\' TV show', 'A sitcom',
  'A game show', 'A musical instrument', 'A dance', 'A kind of music', 'A magazine or newspaper',
  'A cartoon', 'Something at a circus or carnival', 'Something at a concert', 'A scary movie', 'A children\'s book',
  'A reality TV show', 'A movie you have seen more than twice', 'A song everybody knows', 'A toy', 'A game kids play',
  'A hobby', 'A website or app', 'A holiday', 'A movie star', 'An award or awards show',

  // Sports & outdoors
  'A sport', 'A team name (any sport)', 'An Olympic event', 'Something you need to go fishing', 'Sports equipment',
  'Something at a gym', 'Something you yell at a game', 'Something you take camping', 'A summer activity', 'A winter activity',
  'A weekend activity', 'Something at a football game', 'A word about exercise', 'Something you do at the beach', 'Something on a hiking trail',

  // Around the house
  'Something in the kitchen', 'Something in the bathroom', 'Something in a garage', 'A piece of furniture', 'A household chore',
  'A tool', 'Something you plug in', 'Something in a junk drawer', 'Something under the bed', 'Something in a purse or wallet',
  'A cleaning product', 'Something on a desk', 'An appliance', 'Something you throw away', 'Something you replace',
  'Something you store things in', 'Something in the attic or basement', 'Something in a medicine cabinet', 'Something in a suitcase', 'Something in a backpack',
  'Something in a vending machine', 'Something that comes in the mail', 'Something you keep in your car', 'Something that uses a remote', 'Something that needs batteries',
  'An electronic gadget', 'Something in this room', 'Something you sit on', 'Something you hang on a wall', 'A school supply',
  'Something in a grocery store', 'Something from a hardware store', 'Something from a pharmacy', 'Something in a souvenir shop', 'Something you order online',

  // Things that are...
  'Something soft', 'Something round', 'Something red', 'Something green', 'Something yellow',
  'Something blue', 'Something black', 'Something cold', 'Something hot', 'Something loud',
  'Something sharp', 'Something heavy', 'Something tiny', 'Something that smells good', 'Something that smells bad',
  'Something that bounces or jumps', 'Something that melts', 'Something with buttons', 'Something with a handle', 'Something with wheels',
  'Something with a lid', 'Something square', 'Something sticky', 'Something that flies', 'Something that floats',
  'Something that breaks easily', 'Something you fold', 'Something made of wood', 'Something made of metal', 'Something made of glass',
  'Something made of paper', 'Something that comes in pairs', 'Something that spins', 'Something that makes noise', 'Something that glows',

  // Clothing & body
  'An article of clothing', 'Something you wear on your head', 'Footwear', 'A piece of jewelry', 'A fabric or material',
  'A part of the body', 'A hairstyle', 'Something you put on your face', 'A brand of clothing or shoes', 'Something you wear to a wedding',
  'Something you wear in winter', 'Something you wear at the beach', 'A reason to see a doctor', 'A Halloween costume', 'A cosmetic or toiletry',
  'Something you are allergic to', 'An illness or injury',

  // Getting around & stuff you buy
  'A car', 'A way to get from here to there', 'A part of a car', 'Something with an engine', 'A brand name',
  'A company', 'Something you save up to buy', 'A gift for a grandparent', 'A gift for a kid', 'Something you collect',
  'Something advertised on TV', 'Something that costs too much', 'Something you get for free', 'Something you regret buying', 'Something you rent or borrow',

  // Everyday life
  'An excuse for being late', 'A reason to celebrate', 'Something you do on vacation', 'Something you do on a rainy day', 'A bad habit',
  'A good habit', 'Something you are afraid of', 'Something that makes you smile', 'Something you do every morning', 'Something you do before bed',
  'A compliment', 'A way to say hello or goodbye', 'A school subject', 'Something to bring to a deserted island', 'A superpower',
  'Something you can never have too many of', 'Something old-fashioned', 'Something at a wedding', 'Something at a birthday party', 'Something at a family reunion',
  'Something you lose all the time', 'Something in grandma\'s house', 'Something a dog would chew', 'Something you shout', 'Something you can\'t live without',
  'A New Year\'s resolution', 'Something you do at work', 'Something you do on a date', 'Something you do at a party', 'Something you bring to a party',
  'A reason to make a phone call', 'Something you forget', 'Something you make', 'Something you wish you were good at', 'Something that takes forever',

  // Trouble & opinions
  'A reason to quit your job', 'Something you shouldn\'t touch', 'Something you hide', 'A crime', 'A weapon',
  'Something that can kill you', 'A reason to call 911', 'A reason to stay home', 'Something kids get in trouble for', 'Something that keeps you up at night',
  'Something you should not say to your boss', 'Something that annoys you', 'Something parents always say', 'A lie people tell', 'A sign you are getting old',
  'Something that gets better with age', 'Something you do when nobody is watching', 'Something you whisper', 'A reason to throw a party', 'Something you would wish for',

  // Words
  'A word to describe your family', 'An adjective to describe a person', 'A verb', 'A four-letter word', 'Something you say when you are surprised',
  'A word about money', 'A color', 'A language', 'An acronym or abbreviation', 'A sound or noise',
];

// Small, fast, deterministic random number generator (mulberry32).
function rng(seed) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function hash(str) {
  let h = 2166136261;
  for (let i = 0; i < str.length; i++) h = Math.imul(h ^ str.charCodeAt(i), 16777619);
  return h >>> 0;
}

export function shuffled(list, seed) {
  const r = rng(hash(seed));
  const a = list.slice();
  for (let i = a.length - 1; i > 0; i--) {
    const j = Math.floor(r() * (i + 1));
    [a[i], a[j]] = [a[j], a[i]];
  }
  return a;
}

// The 5 prompts for a day. The whole list is shuffled once per "cycle" of
// several weeks and dealt out 35 a week, so no prompt repeats within a cycle
// (9 weeks with ~350 prompts). Weeks before CYCLES_START used a per-week shuffle.
const CYCLES_START = '2026-11-16'; // a Monday
const PER_WEEK = 35;

export function promptsFor(dayId, weekId, weekdayIdx) {
  const special = SPECIAL_CARDS[dayId];
  if (special?.prompts?.length >= 5) return special.prompts.slice(0, 5); // the rest: see withSpecial
  if (weekId < CYCLES_START) {
    const deck = shuffled(PROMPTS, `week:${weekId}`);
    return deck.slice(weekdayIdx * 5, weekdayIdx * 5 + 5);
  }
  const theme = themeFor(weekId);
  if (theme?.prompts) return theme.prompts.slice(weekdayIdx * 5, weekdayIdx * 5 + 5);
  // The cycle pauses for themed weeks: count only the normal weeks since CYCLES_START.
  let weekNo = Math.round((Date.parse(`${weekId}T12:00:00Z`) - Date.parse(`${CYCLES_START}T12:00:00Z`)) / (7 * 86400e3));
  for (let w = THEMES_START; w < weekId; w = nextMonday(w, THEME_EVERY)) if (themeFor(w)?.prompts) weekNo--;
  const weeksPerCycle = Math.max(1, Math.floor(PROMPTS.length / PER_WEEK));
  const deck = shuffled(PROMPTS, `cycle:${Math.floor(weekNo / weeksPerCycle)}`);
  const start = (weekNo % weeksPerCycle) * PER_WEEK + weekdayIdx * 5;
  return deck.slice(start, start + 5);
}

const nextMonday = (w, weeks) => new Date(Date.parse(`${w}T12:00:00Z`) + weeks * 7 * 86400e3).toISOString().slice(0, 10);

// Safety net for when the list is edited mid-week: swap out any prompt that was
// already played this week for one that wasn't. Same result on every phone.
// In a themed week, pass its prompts as `preferred` so spares stay on theme.
export function swapRepeats(prompts, usedThisWeek, seed, preferred = []) {
  const used = new Set(usedThisWeek);
  if (!prompts.some((p) => used.has(p))) return prompts;
  const spares = [...shuffled(preferred, `spare:${seed}`), ...shuffled(PROMPTS, `spare:${seed}`)].filter((p) => !used.has(p) && !prompts.includes(p));
  return prompts.map((p) => (used.has(p) && spares.length ? spares.shift() : p));
}

// Pick a random letter that hasn't been used yet this week.
export function rollLetter(usedThisWeek = [], random = Math.random, letters = LETTERS) {
  const pool = letters.filter((l) => !usedThisWeek.includes(l));
  const from = pool.length ? pool : letters;
  return from[Math.floor(random() * from.length)];
}
