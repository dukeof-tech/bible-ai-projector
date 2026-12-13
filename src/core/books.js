// The 66 books in KJV order, with the ways they are spoken, typed or mis-heard.
// `ambiguous: true` marks names that are also ordinary words or people's names
// ("Mark", "John", "Numbers", "Acts"...). For those, a bare "Mark 2" is not enough:
// we need a verse, the word "chapter", or "the book of" before auto-projecting.

const BOOKS = [
  ['Genesis', ['genesis', 'gen', 'gn', 'ge']],
  ['Exodus', ['exodus', 'exo', 'ex', 'exod']],
  ['Leviticus', ['leviticus', 'lev', 'lv', 'le']],
  ['Numbers', ['numbers', 'num', 'nm', 'nu'], true],
  ['Deuteronomy', ['deuteronomy', 'deut', 'dt', 'deu', 'de']],
  ['Joshua', ['joshua', 'josh', 'jos'], true],
  ['Judges', ['judges', 'judg', 'jdg', 'jg'], true],
  ['Ruth', ['ruth', 'ru', 'rut'], true],
  ['1 Samuel', ['1 samuel', '1 sam', '1sam', '1 sa', '1sa', '1 sm']],
  ['2 Samuel', ['2 samuel', '2 sam', '2sam', '2 sa', '2sa', '2 sm']],
  ['1 Kings', ['1 kings', '1 kgs', '1kgs', '1 ki', '1ki', '1 kin']],
  ['2 Kings', ['2 kings', '2 kgs', '2kgs', '2 ki', '2ki', '2 kin']],
  ['1 Chronicles', ['1 chronicles', '1 chron', '1 chr', '1chr', '1 ch', '1ch']],
  ['2 Chronicles', ['2 chronicles', '2 chron', '2 chr', '2chr', '2 ch', '2ch']],
  ['Ezra', ['ezra', 'ezr'], true],
  ['Nehemiah', ['nehemiah', 'neh', 'ne']],
  ['Esther', ['esther', 'est', 'esth', 'es'], true],
  ['Job', ['job', 'jb'], true],
  ['Psalms', ['psalms', 'psalm', 'ps', 'psa', 'psm', 'pss', 'salm', 'salms']],
  ['Proverbs', ['proverbs', 'proverb', 'prov', 'pro', 'prv', 'pr']],
  ['Ecclesiastes', ['ecclesiastes', 'eccl', 'eccles', 'ecc', 'ec', 'qoh']],
  ['Song of Solomon', ['song of solomon', 'song of songs', 'songs of solomon', 'song', 'songs', 'sos', 'so', 'canticles']],
  ['Isaiah', ['isaiah', 'isa', 'is']],
  ['Jeremiah', ['jeremiah', 'jer', 'je', 'jr']],
  ['Lamentations', ['lamentations', 'lam', 'la']],
  ['Ezekiel', ['ezekiel', 'ezek', 'eze', 'ezk']],
  ['Daniel', ['daniel', 'dan', 'da', 'dn'], true],
  ['Hosea', ['hosea', 'hos', 'ho']],
  ['Joel', ['joel', 'jl', 'joe'], true],
  ['Amos', ['amos', 'am'], true],
  ['Obadiah', ['obadiah', 'obad', 'ob']],
  ['Jonah', ['jonah', 'jnh', 'jon'], true],
  ['Micah', ['micah', 'mic', 'mc'], true],
  ['Nahum', ['nahum', 'nah', 'na']],
  ['Habakkuk', ['habakkuk', 'hab', 'hb']],
  ['Zephaniah', ['zephaniah', 'zeph', 'zep', 'zp']],
  ['Haggai', ['haggai', 'hag', 'hg']],
  ['Zechariah', ['zechariah', 'zech', 'zec', 'zc']],
  ['Malachi', ['malachi', 'mal', 'ml']],
  ['Matthew', ['matthew', 'matt', 'mat', 'mt'], true],
  ['Mark', ['mark', 'mrk', 'mk', 'mr'], true],
  ['Luke', ['luke', 'luk', 'lk'], true],
  ['John', ['john', 'jhn', 'jn', 'joh'], true],
  ['Acts', ['acts', 'act', 'ac', 'acts of the apostles'], true],
  ['Romans', ['romans', 'rom', 'ro', 'rm']],
  ['1 Corinthians', ['1 corinthians', '1 cor', '1cor', '1 co', '1co']],
  ['2 Corinthians', ['2 corinthians', '2 cor', '2cor', '2 co', '2co']],
  ['Galatians', ['galatians', 'gal', 'ga']],
  ['Ephesians', ['ephesians', 'eph', 'ephes']],
  ['Philippians', ['philippians', 'phil', 'php', 'philipians']],
  ['Colossians', ['colossians', 'col', 'co']],
  ['1 Thessalonians', ['1 thessalonians', '1 thess', '1thess', '1 thes', '1 th', '1th']],
  ['2 Thessalonians', ['2 thessalonians', '2 thess', '2thess', '2 thes', '2 th', '2th']],
  ['1 Timothy', ['1 timothy', '1 tim', '1tim', '1 ti', '1ti']],
  ['2 Timothy', ['2 timothy', '2 tim', '2tim', '2 ti', '2ti']],
  ['Titus', ['titus', 'tit', 'ti'], true],
  ['Philemon', ['philemon', 'philem', 'phm', 'pm']],
  ['Hebrews', ['hebrews', 'heb']],
  ['James', ['james', 'jas', 'jm'], true],
  ['1 Peter', ['1 peter', '1 pet', '1pet', '1 pe', '1pe', '1 pt']],
  ['2 Peter', ['2 peter', '2 pet', '2pet', '2 pe', '2pe', '2 pt']],
  ['1 John', ['1 john', '1 jn', '1jn', '1 jhn', '1john']],
  ['2 John', ['2 john', '2 jn', '2jn', '2 jhn', '2john']],
  ['3 John', ['3 john', '3 jn', '3jn', '3 jhn', '3john']],
  ['Jude', ['jude', 'jud', 'jd'], true],
  ['Revelation', ['revelation', 'revelations', 'rev', 're', 'rv']],
].map(([name, aliases, ambiguous], index) => ({ index, name, aliases, ambiguous: !!ambiguous }));

// Aliases that are only safe when typed into the search box, never from speech
// (two-letter abbreviations are common English words: "is", "am", "so", "re"...).
function isSpeechSafeAlias(alias, book) {
  if (alias === book.name.toLowerCase()) return true;
  const SPOKEN_EXTRA = new Set([
    'psalm', 'proverb', 'song of songs', 'songs of solomon', 'revelations',
    'acts of the apostles', 'philipians', 'salm', 'salms',
  ]);
  if (SPOKEN_EXTRA.has(alias)) return true;
  // Numbered books spoken as "1 corinthians" etc. are handled via the full name.
  return false;
}

module.exports = { BOOKS, isSpeechSafeAlias };
