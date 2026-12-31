// Turns the notes an owner has saved about a cat into the short text on the
// shared card. Nothing is made up: what the rules do not know is shown in the
// owner's own words, and what is missing comes back empty.

const clean = (text) => String(text ?? '').replace(/\s+/g, ' ').trim();
const upperFirst = (text) => text.charAt(0).toUpperCase() + text.slice(1);
const sentence = (text) => `${upperFirst(text)}${/[.!?]$/.test(text) ? '' : '.'}`;

// "Silver Shaded" -> "Silver shaded", but "WCF" stays "WCF"
export const softCase = (text) => upperFirst(clean(text).split(' ')
  .map((word) => (/[A-Z].*[A-Z]|\d/.test(word) ? word : word.toLowerCase()))
  .join(' '));

/* ---- Dates and age ---- */

const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
const toMs = (iso) => Date.parse(`${iso}T00:00:00Z`);
export const addDays = (iso, days) => new Date(toMs(iso) + days * 864e5).toISOString().slice(0, 10);

// The year is only shown when the date is far from today
export function cardDate(iso, today) {
  const [year, month, day] = iso.split('-').map(Number);
  const far = Math.abs(toMs(iso) - toMs(today)) > 300 * 864e5;
  return `${MONTHS[month - 1]} ${day}${far ? `, ${year}` : ''}`;
}

export function cardAge(days) {
  if (days < 14) return { value: days, unit: days === 1 ? 'day' : 'days' };
  if (days < 183) return { value: Math.floor(days / 7), unit: 'wk' };
  if (days < 730) return { value: Math.floor(days / 30.4375), unit: 'mo' };
  return { value: Math.floor(days / 365), unit: Math.floor(days / 365) === 1 ? 'yr' : 'yrs' };
}

export function ageName(days) {
  const [value, unit] = days % 30 === 0 ? [days / 30, 'month'] : days % 7 === 0 ? [days / 7, 'week'] : [days, 'day'];
  return `${value} ${unit}${value === 1 ? '' : 's'}`;
}

/* ---- Vaccines, deworming and papers ---- */

const EMPTY = /^(n\/?a|none|no|nil|unknown|tba|tbd|not applicable|wala( pa)?|[-–—.?]*)$/i;
const NOT_DONE = /\b(pending|not|no|none|never|without|schedul\w*|due|upcoming|next|soon|later|waiting|awaiting|processing|unvaccinated|tba|tbd|to follow|to be|will|needs?|wala)\b|n['’]t\b/i;

// Splits "1st 4-in-1 completed; 2nd booster scheduled" into what is done and what is not
function doneParts(text) {
  const parts = clean(text)
    .replace(/[()]/g, ';')
    .split(/[;,.+&]|\s[–—-]\s|\band\b|\bbut\b/i)
    .map((part) => part.trim())
    .filter((part) => part && !EMPTY.test(part));
  return { done: parts.filter((p) => !NOT_DONE.test(p)), open: parts.filter((p) => NOT_DONE.test(p)) };
}

const WORDS = { first: 1, second: 2, third: 3, fourth: 4, one: 1, two: 2, three: 3, four: 4, once: 1, twice: 2 };

function countIn(parts) {
  let best = 0;
  for (const part of parts) {
    const text = part.replace(/\d+[- ]?in[- ]?\d+/gi, ' ').toLowerCase();
    const found = text.match(/\b(\d{1,2})\s*(?:x|×|st|nd|rd|th|times|doses?|shots?)(?![a-z])/)
      || text.match(/(?:dose|shot|booster|x|×|#)\s*#?\s*(\d{1,2})\b/);
    const word = text.match(/\b(first|second|third|fourth|once|twice|(?:one|two|three|four)(?= (?:doses?|shots?)))\b/);
    best = Math.max(best, found ? Number(found[1]) : 0, word ? WORDS[word[1]] : 0);
  }
  return best;
}

function treatment(text, logs) {
  const note = clean(text);
  if (!note) return logs ? { done: logs, planned: 0, parts: [] } : null;
  if (EMPTY.test(note)) return null;
  const ofTotal = note.replace(/\d+[- ]?in[- ]?\d+/gi, ' ').match(/\b(\d{1,2})\s*(?:of|\/)\s*(\d{1,2})\b/);
  const { done, open } = doneParts(note);
  if (ofTotal && Number(ofTotal[1]) > 0) return { done: Number(ofTotal[1]), planned: Number(ofTotal[2]), parts: done };
  if (!done.length) return null;
  const count = countIn(done);
  const planned = count && open.some((p) => /booster|dose|shot|vacc|\d(st|nd|rd|th)\b/i.test(p)) ? Math.max(countIn(open), count + 1) : 0;
  return { done: count, planned, parts: done };
}

const doneWord = (note) => (/up[- ]to[- ]date|\bupdated\b/i.test(note) ? 'Up to date' : 'Done');
const dosesDone = (n) => (n === 1 ? 'Dose 1 done' : `${n} doses done`);

// The newest vaccine in the health records, and whether it was a booster
export function vaccineRecord(timeline) {
  const logs = (timeline || []).filter((t) => t.log_type === 'Vaccination');
  const booster = logs.find((t) => /booster|\b2nd\b|second|(?:#|dose )2/i.test(t.title));
  const log = booster || logs[0];
  return log ? { date: log.administered_date, isBooster: Boolean(booster) } : null;
}

export function vaccineFact(text, timeline, today) {
  const logs = (timeline || []).filter((t) => t.log_type === 'Vaccination').length;
  const t = treatment(text, logs);
  if (!t) return null;
  const note = clean(text);
  const core = note.match(/\b\d+[- ]in[- ]\d+\b/i);
  const short = t.done
    ? (t.planned > t.done ? `${t.done} of ${t.planned}` : `${t.done} ${t.done === 1 ? 'dose' : 'doses'}`)
    : doneWord(note);
  let detail = note;
  if (t.done) {
    const record = vaccineRecord(timeline);
    detail = [
      dosesDone(t.done),
      t.parts.some((p) => /rabies/i.test(p)) ? 'anti-rabies done' : '',
      record ? `${record.isBooster ? 'booster' : 'last'} ${cardDate(record.date, today)}`
        : t.planned > t.done ? 'booster to follow' : ''
    ].filter(Boolean).join(' · ');
  }
  return { short, label: t.done && core ? `Vaccine, ${core[0].replaceAll(' ', '-')}` : 'Vaccine', detail };
}

export function dewormFact(text, timeline, today) {
  const logs = (timeline || []).filter((t) => t.log_type === 'Deworming');
  const t = treatment(text, logs.length);
  if (!t) return null;
  return {
    short: t.done ? `${t.done}×` : doneWord(clean(text)),
    detail: t.done
      ? [dosesDone(t.done), logs[0] ? `last ${cardDate(logs[0].administered_date, today)}` : ''].filter(Boolean).join(' · ')
      : clean(text)
  };
}

export function paperFact(text) {
  const note = clean(text);
  if (EMPTY.test(note)) return null;
  const items = doneParts(note).done
    .map((part) => softCase(part.replace(/\s*\b(available|on file|included|provided|ready)$/i, '').replace(/vaccination/gi, 'vaccine')))
    .filter(Boolean);
  if (!items.length) return null;
  const all = items.join(' ');
  const registry = items.find((item) => /\b(CFA|WCF|TICA|CCCI|PCFI|FIFe)\b|regist|certificate/i.test(item));
  const short = /pedigree/i.test(all) ? 'Pedigree'
    : registry ? (registry.length <= 13 ? registry : 'Registered')
      : /vacc|clinic|booklet|\bcard\b/i.test(all) ? 'Clinic card'
        : items[0].length <= 13 ? items[0] : 'Included';
  return { short, items };
}

/* ---- Personality ---- */

const TEMPERS = new RegExp(`\\b(${[
  'active', 'adventurous', 'affectionate', 'alert', 'attentive', 'bold', 'brave', 'calm', 'charming', 'cheeky', 'cheerful', 'chill',
  'clever', 'clingy', 'confident', 'cuddler', 'cuddly', 'curious', 'docile', 'easygoing', 'easy-going', 'energetic', 'explorer',
  'feisty', 'floppy', 'friendly', 'gentle', 'goofy', 'happy', 'independent', 'kind', 'laid-back', 'lazy', 'lively', 'loving',
  'mellow', 'mischievous', 'observant', 'observer', 'outgoing', 'patient', 'playful', 'quiet', 'relaxed', 'sassy', 'shy', 'silly',
  'sleeper', 'sleepy', 'smart', 'snuggly', 'sociable', 'social', 'spunky', 'sweet', 'sweet-tempered', 'good-tempered', 'talkative',
  'tame', 'vocal', 'malambing', 'makulit', 'mabait', 'maamo'
].join('|')})\\b`, 'i');
// With one of these words, the sentence may mean the opposite of a nice habit
const CAREFUL = /\b(not|no|never|without|hates?|dislikes?|afraid|scared|fears?|avoids?|shy|timid|nervous|wary|aggressive|bites?|scratches|only if|hindi|ayaw|takot)\b|n['’]t\b/i;
const JOINING = /\b(to|with|at|in|on|of|for|from|when|while|if|but|around|after|before|by)\b/i;
// Health and age have their own place on the back of the card
const ELSEWHERE = /\b(rearing|vaccin\w*|boosters?|deworm\w*|release|(weeks?|months?) old)\b/i;

const HABITS = [
  ['Window nap', 'sun', /window.*\b(nap|sleep|loung|sun)|\b(nap|sleep|loung|sun)\w*.*window|sunbath/i],
  ['Brushing', 'comb', /\b(brush|groom|comb)/i],
  ['Happy purrs', 'heart', /\bpurr/i],
  ['Lap time', 'heart', /\blaps?\b/i],
  ['Cuddle time', 'heart', /\b(cuddl|snuggl|hug|held\b|carried\b|picked up\b|belly rub)/i],
  ['Meal time', 'bowl', /\b(meal|food|eat|treat|snack|dinner|breakfast|kibble|hungry)/i],
  ['Nap time', 'moon', /\b(nap|sleep|doz)/i],
  ['Play time', 'ball', /\b(wand|feather|toy|play|chas|ball|string|zoom|fetch|laser)/i],
  ['Warm welcome', 'door', /\b(greet|guest|visitor|stranger|people|famil)/i],
  ['With children', 'heart', /\b(kids?|child)/i],
  ['Other pets', 'paw', /\b(dogs?|other cats|other pets|siblings?|littermates?)\b/i],
  ['Quiet corner', 'moon', /\b(quiet|peaceful)/i],
  ['Climbing', 'star', /\b(climb|jump|cat tree|tower|shel(f|ves))/i],
  ['Chatty', 'chat', /\b(meow|vocal|talk|chat|chirp)/i],
  ['Litter box', 'paw', /\b(litter[- ]?(box|train)|potty)/i],
  ['Little shadow', 'paw', /\b(follow|clingy|shadow)/i],
  ['Explorer', 'star', /\b(explor|curious|adventur)/i]
];

// Two habits that are worded nicer than the note, with the same meaning
const SPECIAL = [
  [/^(?=.*\bwindow)(?=.*\bnaps?\b)(?=.*\bafternoon)/i, 'Window nap', 'Claims the sunniest window every afternoon.'],
  [/^(?=.*\bgentle\b)(?=.*\bbrushing\b)/i, 'Gentle brush', 'Enjoys slow, gentle brushing sessions.']
];

const habitOf = (text) => (CAREFUL.test(text) ? null : HABITS.find(([, , re]) => re.test(text)) || null);
const wordCount = (text) => text.split(' ').length;

function nicknameFrom(text) {
  const words = text.replace(/^(a|an|the)\s+/i, '').replace(/\s+and\s+/gi, ' & ');
  if (!words || wordCount(words) > 4 || !TEMPERS.test(words) || CAREFUL.test(words.replace(/\bshy\b/i, '')) || JOINING.test(words)) return '';
  // "Loves", "Enjoys", "Greets": what the cat does, not what it is like
  if (/^(?!\w*(ous|ss)\b)\w+s\b/i.test(words)) return '';
  return words.replace(/(^|[\s-])([a-zñ])/gi, (m, gap, letter) => gap + letter.toUpperCase());
}

export function personalityFacts(text, kind = 'Kitten') {
  const sentences = clean(text).split(/[;.!?]+/)
    .map((part) => part.split(',').map((p) => p.trim().replace(/^(and|but|also)\s+/i, '')).filter(Boolean))
    .filter((parts) => parts.length);
  let nickname = '';
  const phrases = [];
  sentences.forEach((parts, s) => {
    let rest = parts;
    if (s === 0) {
      nickname = nicknameFrom(rest[0]);
      if (nickname) {
        rest = rest.slice(1);
        // "Playful, curious, ..." are both short descriptions
        const second = rest[0] && wordCount(rest[0]) === 1 && wordCount(nickname) === 1 ? nicknameFrom(rest[0]) : '';
        if (second) {
          nickname = `${nickname} & ${second}`;
          rest = rest.slice(1);
        }
      } else {
        // "Sweet-tempered and follows owners around"
        const cut = rest[0].match(/^(\S+(?: \S+)?) and (.+)$/i);
        const first = cut && nicknameFrom(cut[1]);
        if (first && wordCount(cut[2]) > 1 && !JOINING.test(cut[1]) && /^\w+s\b/i.test(cut[2])) {
          nickname = first;
          rest = [cut[2], ...rest.slice(1)];
        }
      }
    }
    // "I do not like naps, brushing or baths": a list after a "not" stays in one piece
    if (rest.some((p) => CAREFUL.test(p))) rest = [rest.join(', ')];
    phrases.push(...rest.filter((p) => !ELSEWHERE.test(p)));
  });

  const traits = [];
  const other = [];
  const add = (phrase) => {
    const habit = habitOf(phrase);
    if (!habit) return other.push(phrase);
    const special = SPECIAL.find(([re]) => re.test(phrase));
    const title = special ? special[1] : habit[0];
    const same = traits.find((t) => t.title === title);
    if (same) same.line += ` ${sentence(phrase)}`;
    else traits.push({ title, icon: habit[1], line: special ? special[2] : sentence(phrase) });
  };
  for (const phrase of phrases) {
    // "Enjoys window naps and gentle brushing" are two habits
    const [, left, right] = phrase.match(/^(.+?) and (.+)$/i) || [];
    const [a, b] = left ? [habitOf(left), habitOf(right)] : [];
    if (a && b && a !== b && !CAREFUL.test(phrase) && wordCount(left) > 1 && wordCount(right) > 1) {
      const verb = left.match(/^(loves|enjoys|likes|adores)\b/i);
      add(left);
      add(verb && !/^\w+s\b/i.test(right) ? `${verb[1]} ${right}` : right);
    } else add(phrase);
  }
  // Everything else shares one place, so nothing the owner wrote gets lost
  const own = other.length ? [{ title: 'Good to know', icon: 'info', line: other.map(sentence).join(' ') }] : [];
  return {
    nickname: nickname && !/\b(kitten|cat|boy|girl|baby)$/i.test(nickname) ? `${nickname} ${kind}` : nickname,
    traits: [...traits.slice(0, 3 - own.length), ...own]
  };
}

/* ---- Family, place and contact ---- */

// Any saved text, or empty when it only says "none", "unknown" or "-"
export const known = (text) => (EMPTY.test(clean(text)) ? '' : clean(text));

// "Kiki (Scottish Fold)" -> name and breed
export function parentFact(label) {
  const text = clean(label);
  if (EMPTY.test(text)) return null;
  const [, name, breed] = text.match(/^(.+?)\s*\(([^()]*)\)$/) || [null, text, ''];
  return { name, breed: EMPTY.test(clean(breed)) ? '' : clean(breed) };
}

// Only the city: "Quezon City — Vertis North / Katipunan" -> "Quezon City"
export function cityFact(area) {
  const parts = clean(area).split(/\s[–—-]\s|[–—/|;,()]/).map((p) => p.trim()).filter((p) => p && !EMPTY.test(p));
  return parts.find((p) => /\bcity\b/i.test(p) && !/\d/.test(p)) || parts.find((p) => !/\d/.test(p)) || '';
}

export function litterFact(name) {
  const text = known(name);
  if (!text) return '';
  return /\blitter\b/i.test(text) ? text.replace(/\blitter$/i, 'litter') : `${text} litter`;
}

export const initials = (name) => clean(name).split(' ').map((w) => w.match(/[\p{L}\p{N}]/u)?.[0] || '').join('').slice(0, 2).toUpperCase();

const CHAT_HOSTS = /^((www|m|web|business)\.)?(m\.me|messenger\.com|facebook\.com|fb\.com|fb\.me)$/;

// Only real Messenger and Facebook links open. Anything else gives no link.
export function messengerUrl(contact) {
  for (const word of clean(contact).split(' ')) {
    if (/^@[\w.]{3,50}$/.test(word)) return `https://m.me/${word.slice(1)}`;
    if (!/^(https?:\/\/)?[\w.-]+\/[^\s\\]+$/i.test(word)) continue;
    try {
      const url = new URL(word.replace(/^(https?:\/\/)?/i, 'https://'));
      if (CHAT_HOSTS.test(url.hostname) && !url.port && !url.username && url.pathname.length > 1) return url.href;
    } catch {
      // not a link
    }
  }
  return '';
}

// A contact without a link, such as a page name, can still be read
export function contactName(contact) {
  const text = clean(contact);
  return EMPTY.test(text) || messengerUrl(text) || /[/\\:<>]|\.\w{2,}/.test(text) ? '' : text;
}

export function phoneUrl(phone) {
  const first = clean(phone).split(/[/,;]|\bor\b/i)[0].trim();
  const digits = first.replace(/\D/g, '');
  if (!/^\+?[\d\s().-]+$/.test(first) || digits.length < 7 || digits.length > 15) return '';
  return `tel:${first.startsWith('+') ? '+' : ''}${digits}`;
}
