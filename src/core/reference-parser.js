// Finds Bible references in transcribed speech or typed search text.
//
//   "turn with me to John chapter three verse sixteen"  -> John 3:16
//   "First Corinthians 13 verses 4 to 7"                 -> 1 Corinthians 13:4-7
//   "Psalm 23"                                           -> Psalms 23:1
//   "verse 17"                                           -> relative to the current chapter
//   "next verse"                                         -> step forward
const { BOOKS, isSpeechSafeAlias } = require('./books');
const { tokenize } = require('./text');

const NUMBERED_BASES = ['samuel', 'kings', 'chronicles', 'corinthians', 'thessalonians', 'timothy', 'peter', 'john'];
const ROMAN = { i: '1', ii: '2', iii: '3' };
const VERSE_WORDS = new Set(['verse', 'verses', 'vs', 'vv', 'v']);
const CHAPTER_WORDS = new Set(['chapter', 'chapters', 'ch', 'chap']);
const RANGE_WORDS = new Set(['-', 'to', 'through', 'thru', 'till', 'until', 'and']);
const BRIDGE_WORDS = new Set(['and', 'from', 'at', 'in', 'of']);
const BOOK_INTRO = [['book', 'of'], ['gospel', 'of'], ['according', 'to'], ['epistle', 'of'], ['letter', 'to'], ['letter', 'of']];

function buildAliasTable(mode) {
  const table = new Map();
  let maxLen = 1;
  for (const book of BOOKS) {
    const aliases = mode === 'speech' ? book.aliases.filter((a) => isSpeechSafeAlias(a, book)) : book.aliases;
    for (const alias of aliases) {
      const key = tokenize(alias).join(' ');
      if (!table.has(key)) table.set(key, book);
      maxLen = Math.max(maxLen, key.split(' ').length);
    }
  }
  return { table, maxLen };
}

const TABLES = { speech: buildAliasTable('speech'), typed: buildAliasTable('typed') };
const isNum = (t) => t !== undefined && /^\d+$/.test(t);

function matchBook(tokens, i, mode) {
  const { table, maxLen } = TABLES[mode];
  // Numbered-book prefixes: "1st", "first", "I", "II", "one", ...
  let prefix = null;
  if (ROMAN[tokens[i]] && NUMBERED_BASES.includes(tokens[i + 1])) prefix = ROMAN[tokens[i]];
  else if (/^[123]$/.test(tokens[i]) && NUMBERED_BASES.includes(tokens[i + 1])) prefix = tokens[i];
  if (prefix) {
    // Do not read "chapter 2 John says" as 2 John.
    const prev = tokens[i - 1];
    if (!(CHAPTER_WORDS.has(prev) || VERSE_WORDS.has(prev) || prev === ':' || RANGE_WORDS.has(prev) || isNum(prev))) {
      const book = table.get(`${prefix} ${tokens[i + 1]}`);
      if (book) return { book, length: 2 };
    }
  }
  for (let len = Math.min(maxLen, tokens.length - i); len >= 1; len--) {
    const key = tokens.slice(i, i + len).join(' ');
    const book = table.get(key);
    if (book) {
      // "John" right after a number is "1 John" etc., already handled above.
      if (len === 1 && /^\d/.test(key)) continue;
      return { book, length: len };
    }
  }
  return null;
}

function precededByIntro(tokens, i) {
  return BOOK_INTRO.some(([a, b]) => tokens[i - 2] === a && tokens[i - 1] === b);
}

/**
 * Reads "[chapter] C [: | verse | ,] V [to V2]" starting at token j.
 * Returns {chapter, verse, verseEnd, end, hasChapterWord} or null.
 */
function readNumbers(tokens, j, { allowFiller }) {
  let hasChapterWord = false;
  let k = j;
  if (allowFiller) {
    // "Romans, we will be reading from chapter 8" - allow a short gap before "chapter".
    for (let gap = 0; gap <= 6 && k + gap < tokens.length; gap++) {
      if (CHAPTER_WORDS.has(tokens[k + gap]) && isNum(tokens[k + gap + 1])) {
        k += gap;
        break;
      }
      if (isNum(tokens[k + gap]) || matchBook(tokens, k + gap, 'speech')) break;
    }
  }
  if (CHAPTER_WORDS.has(tokens[k])) {
    hasChapterWord = true;
    k++;
  }
  if (!isNum(tokens[k])) return null;
  const chapter = Number(tokens[k]);
  k++;
  let verse = null;
  let verseEnd = null;
  let m = k;
  while (BRIDGE_WORDS.has(tokens[m]) && m - k < 2) m++;
  if (tokens[m] === ':' && isNum(tokens[m + 1])) {
    verse = Number(tokens[m + 1]);
    k = m + 2;
  } else if (VERSE_WORDS.has(tokens[m]) && isNum(tokens[m + 1])) {
    verse = Number(tokens[m + 1]);
    k = m + 2;
  } else if (m === k && isNum(tokens[k])) {
    // "John 3 16" (speech recognisers often drop the colon)
    verse = Number(tokens[k]);
    k++;
  }
  if (verse !== null && RANGE_WORDS.has(tokens[k])) {
    let r = k + 1;
    if (VERSE_WORDS.has(tokens[r])) r++;
    if (isNum(tokens[r]) && Number(tokens[r]) > verse) {
      verseEnd = Number(tokens[r]);
      k = r + 1;
    }
  }
  return { chapter, verse, verseEnd, end: k, hasChapterWord, rawChapter: tokens[j] };
}

function validate(bible, book, nums) {
  let { chapter, verse, verseEnd } = nums;
  if (!bible.chapterCount(book)) return null;
  if (chapter > bible.chapterCount(book) && verse === null) {
    // "John 316" -> John 3:16
    const s = String(chapter);
    for (let cut = 1; cut < s.length; cut++) {
      const c = Number(s.slice(0, cut));
      const v = Number(s.slice(cut));
      if (c >= 1 && v >= 1 && bible.isValid(book, c, v)) return { chapter: c, verse: v, verseEnd: null };
    }
    return null;
  }
  if (chapter < 1 || chapter > bible.chapterCount(book)) return null;
  if (verse !== null && !bible.isValid(book, chapter, verse)) return null;
  if (verseEnd !== null) verseEnd = Math.min(verseEnd, bible.verseCount(book, chapter));
  return { chapter, verse, verseEnd };
}

/**
 * @param {string} text
 * @param {import('./bible').Bible} bible
 * @param {{mode?: 'speech'|'typed'}} [opts]
 * @returns {Array<{kind:string, book?:number, chapter?:number, verse?:number|null, verseEnd?:number|null, index:number}>}
 */
function parseReferences(text, bible, opts = {}) {
  const mode = opts.mode || 'speech';
  const tokens = tokenize(text);
  const found = [];
  let i = 0;
  while (i < tokens.length) {
    const t = tokens[i];

    // "next verse" / "previous verse" / "go back"
    if (mode === 'speech' && (t === 'next' || t === 'previous') && VERSE_WORDS.has(tokens[i + 1])) {
      found.push({ kind: t === 'next' ? 'next' : 'previous', index: i, end: i + 2 });
      i += 2;
      continue;
    }

    const m = matchBook(tokens, i, mode);
    if (m) {
      const j = i + m.length;
      const nums = readNumbers(tokens, j, { allowFiller: mode === 'speech' });
      if (nums) {
        const v = validate(bible, m.book.index, nums);
        const strong =
          mode === 'typed' ||
          v?.verse !== null ||
          nums.hasChapterWord ||
          precededByIntro(tokens, i) ||
          !m.book.ambiguous;
        if (v && strong) {
          found.push({
            kind: 'reference',
            book: m.book.index,
            chapter: v.chapter,
            verse: v.verse,
            verseEnd: v.verseEnd,
            explicitVerse: v.verse !== null,
            index: i,
            end: nums.end,
          });
          i = nums.end;
          continue;
        }
      } else if (mode === 'typed') {
        found.push({ kind: 'reference', book: m.book.index, chapter: 1, verse: null, verseEnd: null, explicitVerse: false, index: i, end: j });
        i = j;
        continue;
      }
      i = j;
      continue;
    }

    // Relative: "verse 17", "verses 17 to 19", "chapter 4 verse 2" (same book).
    if (mode === 'speech' && VERSE_WORDS.has(t) && t !== 'v' && isNum(tokens[i + 1])) {
      const verse = Number(tokens[i + 1]);
      let verseEnd = null;
      let k = i + 2;
      if (RANGE_WORDS.has(tokens[k]) && isNum(tokens[k + 1]) && Number(tokens[k + 1]) > verse) {
        verseEnd = Number(tokens[k + 1]);
        k += 2;
      }
      found.push({ kind: 'relative-verse', verse, verseEnd, index: i, end: k });
      i = k;
      continue;
    }
    if (mode === 'speech' && CHAPTER_WORDS.has(t) && isNum(tokens[i + 1])) {
      const nums = readNumbers(tokens, i, { allowFiller: false });
      if (nums && nums.verse !== null) {
        found.push({ kind: 'relative-chapter', chapter: nums.chapter, verse: nums.verse, verseEnd: nums.verseEnd, index: i, end: nums.end });
        i = nums.end;
        continue;
      }
    }
    i++;
  }
  return found;
}

module.exports = { parseReferences };
