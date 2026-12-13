// Text helpers shared by the reference parser and the quote matcher.

const ONES = {
  zero: 0, one: 1, two: 2, three: 3, four: 4, five: 5, six: 6, seven: 7, eight: 8, nine: 9,
  ten: 10, eleven: 11, twelve: 12, thirteen: 13, fourteen: 14, fifteen: 15, sixteen: 16,
  seventeen: 17, eighteen: 18, nineteen: 19,
};
const TENS = { twenty: 20, thirty: 30, forty: 40, fourty: 40, fifty: 50, sixty: 60, seventy: 70, eighty: 80, ninety: 90 };
const ORDINALS = { first: 1, second: 2, third: 3, '1st': 1, '2nd': 2, '3rd': 3 };

/**
 * Lower-cases, strips punctuation (keeping ":" and "-" between numbers as tokens),
 * and converts spoken numbers to digits: "twenty three" -> "23",
 * "one hundred and nineteen" -> "119", "first" -> "1".
 * Returns an array of string tokens.
 */
function tokenize(input) {
  let s = String(input || '').toLowerCase();
  s = s.replace(/[‘’]/g, "'").replace(/[–—]/g, '-');
  s = s.replace(/(\d)\s*[.:]\s*(\d)/g, '$1 : $2'); // 3:16, 3.16, 3 : 16
  s = s.replace(/(\d)\s*-\s*(\d)/g, '$1 - $2'); // 16-18
  s = s.replace(/([a-z])(\d)/g, '$1 $2'); // jn3 -> jn 3
  s = s.replace(/(\d)(?!st\b|nd\b|rd\b|th\b)([a-z])/g, '$1 $2'); // 3john -> 3 john (keeps 1st)
  s = s.replace(/'s\b/g, '');
  s = s.replace(/[^a-z0-9:\- ]+/g, ' ');
  s = s.replace(/-(?!\s*\d)/g, ' ').replace(/(?<!\d\s*)-/g, ' ');
  const raw = s.split(/\s+/).filter(Boolean);
  return wordsToNumbers(raw);
}

function wordsToNumbers(tokens) {
  const out = [];
  let i = 0;
  while (i < tokens.length) {
    const t = tokens[i];
    if (t in ORDINALS) {
      out.push(String(ORDINALS[t]));
      i++;
      continue;
    }
    if (t in ONES || t in TENS) {
      let value = 0;
      let j = i;
      let consumed = false;
      // [ones] hundred [and] [tens] [ones]
      if (tokens[j] in ONES && tokens[j + 1] === 'hundred') {
        value = ONES[tokens[j]] * 100;
        j += 2;
        consumed = true;
        if (tokens[j] === 'and' && (tokens[j + 1] in ONES || tokens[j + 1] in TENS)) j++;
      }
      if (tokens[j] in TENS) {
        value += TENS[tokens[j]];
        j++;
        consumed = true;
        if (tokens[j] in ONES && ONES[tokens[j]] < 10 && ONES[tokens[j]] > 0) {
          value += ONES[tokens[j]];
          j++;
        }
      } else if (tokens[j] in ONES && (!consumed || value % 100 === 0)) {
        value += ONES[tokens[j]];
        j++;
        consumed = true;
      }
      out.push(String(value));
      i = j;
      continue;
    }
    if (t === 'hundred' && (out.length === 0 || !/^\d+$/.test(out[out.length - 1]))) {
      out.push('100');
      i++;
      continue;
    }
    out.push(t);
    i++;
  }
  return out;
}

// ---------------------------------------------------------------------------
// Normalisation for verse matching. Preachers mix KJV and modern wording and
// speech recognition drops archaic endings, so both sides are folded to a
// common form: "believeth" ~ "believes" ~ "believe", "thee" ~ "you".
const FOLD = {
  thee: 'you', thou: 'you', ye: 'you', you: 'you',
  thy: 'your', thine: 'your', your: 'your', yours: 'your',
  hath: 'have', has: 'have', hast: 'have', had: 'have',
  doth: 'do', does: 'do', dost: 'do', did: 'do', didst: 'do',
  saith: 'say', says: 'say', said: 'say', sayeth: 'say',
  art: 'be', are: 'be', is: 'be', am: 'be', was: 'be', were: 'be', wast: 'be', be: 'be', been: 'be',
  shalt: 'shall', wilt: 'will', canst: 'can', couldest: 'could',
  unto: 'to', upon: 'on', thereof: 'of', whosoever: 'whoever', whoso: 'whoever',
  begat: 'beget', spake: 'speak', spoke: 'speak', spoken: 'speak',
  which: 'that', who: 'that', whom: 'that',
  an: 'a',
};

function stem(w) {
  if (w.length <= 3) return w;
  if (w.endsWith('eth') && w.length > 5) w = w.slice(0, -3);
  else if (w.endsWith('est') && w.length > 6) w = w.slice(0, -3);
  else if (w.endsWith('ing') && w.length > 5) w = w.slice(0, -3);
  else if (w.endsWith('ed') && w.length > 4) w = w.slice(0, -2);
  else if (w.endsWith('es') && w.length > 4) w = w.slice(0, -2);
  else if (w.endsWith('s') && !w.endsWith('ss') && w.length > 3) w = w.slice(0, -1);
  if (w.endsWith('e') && w.length > 3) w = w.slice(0, -1);
  return w;
}

function matchWords(input) {
  const words = String(input || '')
    .toLowerCase()
    .replace(/[‘’]/g, "'")
    .replace(/'s\b/g, '')
    .replace(/[^a-z0-9 ]+/g, ' ')
    .split(/\s+/)
    .filter(Boolean);
  return words.map((w) => FOLD[w] || stem(w));
}

module.exports = { tokenize, wordsToNumbers, matchWords };
