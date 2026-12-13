const test = require('node:test');
const assert = require('node:assert/strict');
const { Bible } = require('../src/core/bible');
const { parseReferences } = require('../src/core/reference-parser');
const { QuoteMatcher } = require('../src/core/quote-matcher');
const { Detector } = require('../src/core/detector');
const { tokenize } = require('../src/core/text');

const bible = Bible.loadDefault();
const matcher = new QuoteMatcher(bible);
const label = (r) => (r ? bible.label(r) : null);

function firstRef(text, mode) {
  const refs = parseReferences(text, bible, { mode }).filter((r) => r.kind === 'reference');
  if (!refs.length) return null;
  const r = refs[refs.length - 1];
  return label({ ...r, verse: r.verse || 1, verseEnd: r.verseEnd || r.verse || 1 });
}

test('bible loads all 31,102 KJV verses', () => {
  assert.equal(bible.verses.length, 31102);
  assert.match(bible.text(42, 3, 16), /^For God so loved the world/);
});

test('number words become digits', () => {
  assert.deepEqual(tokenize('John chapter three verse sixteen'), ['john', 'chapter', '3', 'verse', '16']);
  assert.deepEqual(tokenize('Psalm one hundred and nineteen verse one hundred and five'), ['psalm', '119', 'verse', '105']);
  assert.deepEqual(tokenize('twenty-three'), ['23']);
  assert.deepEqual(tokenize('First Corinthians 13:4-7'), ['1', 'corinthians', '13', ':', '4', '-', '7']);
});

test('spoken references', () => {
  const cases = [
    ['Turn with me to John chapter 3 verse 16.', 'John 3:16'],
    ['turn with me to John chapter three verse sixteen', 'John 3:16'],
    ['John 3:16 says', 'John 3:16'],
    ['John 3, 16', 'John 3:16'],
    ['Romans 8.28', 'Romans 8:28'],
    ['First Corinthians 13 verses 4 to 7', '1 Corinthians 13:4-7'],
    ['1st Corinthians chapter 13, verse 4 through 7', '1 Corinthians 13:4-7'],
    ['second Timothy two fifteen', '2 Timothy 2:15'],
    ['Psalm 23', 'Psalms 23:1'],
    ['Psalms 119 verse 105', 'Psalms 119:105'],
    ['let us read Genesis chapter one verse one', 'Genesis 1:1'],
    ['Revelation 21 verses 1 to 4', 'Revelation 21:1-4'],
    ['the book of Acts chapter 2', 'Acts 2:1'],
    ['Song of Solomon 2:4', 'Song of Solomon 2:4'],
    ['first John one nine', '1 John 1:9'],
    ['Philippians 4 13', 'Philippians 4:13'],
    ['John 316', 'John 3:16'],
    ['Isaiah 53 and verse 5', 'Isaiah 53:5'],
    ['Romans, we will be reading from chapter 12 verse 1', 'Romans 12:1'],
  ];
  for (const [text, expected] of cases) assert.equal(firstRef(text, 'speech'), expected, text);
});

test('ordinary speech is not mistaken for a reference', () => {
  const negatives = [
    'Mark 2 people came late today',
    'the numbers 3 and 4 are on the board',
    'John 3 times told me',
    'is 5 enough',
    'so 3 of us went',
    'acts 2 of kindness',
    'we have 2 john deere tractors', // "2 John" without a chapter
    'in chapter 2 John says', // relative, not 2 John
  ];
  for (const text of negatives) assert.equal(firstRef(text, 'speech'), null, text);
});

test('typed search references', () => {
  assert.equal(firstRef('jn 3 16', 'typed'), 'John 3:16');
  assert.equal(firstRef('1cor13:4', 'typed'), '1 Corinthians 13:4');
  assert.equal(firstRef('ps 23', 'typed'), 'Psalms 23:1');
  assert.equal(firstRef('rev 22:21', 'typed'), 'Revelation 22:21');
  assert.equal(firstRef('II Kings 2:11', 'typed'), '2 Kings 2:11');
  assert.equal(firstRef('gen 1:1-3', 'typed'), 'Genesis 1:1-3');
});

test('quotes are matched to verses', () => {
  const cases = [
    ['for God so loved the world that he gave his only begotten son', 'John 3:16'],
    ['the Lord is my shepherd I shall not want', 'Psalms 23:1'],
    ['I can do all things through Christ which strengtheneth me', 'Philippians 4:13'],
    ['I can do all things through Christ who strengthens me', 'Philippians 4:13'],
    ['and we know that all things work together for good to them that love God', 'Romans 8:28'],
    ['trust in the Lord with all thine heart and lean not unto thine own understanding', 'Proverbs 3:5'],
    ['Jesus wept', 'John 11:35'],
    ['and the Bible says thy word is a lamp unto my feet and a light unto my path amen', 'Psalms 119:105'],
  ];
  for (const [text, expected] of cases) assert.equal(label(matcher.detect(text)), expected, text);
});

test('everyday sermon talk does not trigger a quote', () => {
  const negatives = [
    'good morning church it is good to be in the house of the Lord today',
    'God loves you and he wants the very best for your life this week',
    'please turn to your neighbour and say neighbour you are blessed',
    'in the beginning',
    'and the Lord said unto Moses',
    'we thank God for everything he has done for us this year and we give him all the glory',
  ];
  for (const text of negatives) assert.equal(label(matcher.detect(text)), null, text);
});

test('keyword search finds verses', () => {
  const hits = matcher.search('only begotten son');
  assert.ok(hits.slice(0, 5).some((h) => label({ ...h, verseEnd: h.verse }) === 'John 3:16'));
});

test('detector: references, relative verses, next, quotes and de-duplication', () => {
  let t = 0;
  const d = new Detector(bible, { quoteMatcher: matcher, now: () => t });
  const say = (text) => {
    t += 4000;
    const r = d.push(text);
    return r ? r.label : null;
  };
  assert.equal(say('Good morning everyone, please be seated.'), null);
  assert.equal(say('Turn with me to John chapter 3 verse 16'), 'John 3:16');
  assert.equal(say('For God so loved the world that he gave his only begotten Son'), null); // already showing
  assert.equal(say('that whosoever believeth in him should not perish but have everlasting life'), null);
  assert.equal(say('For God sent not his Son into the world to condemn the world'), 'John 3:17'); // reading on
  assert.equal(say('Now look at verse 19'), 'John 3:19');
  assert.equal(say('next verse'), 'John 3:20');
  assert.equal(say('Turn to Romans chapter 8'), 'Romans 8:1');
  assert.equal(say('verse 28'), 'Romans 8:28');
  assert.equal(say('Lets read it again. Romans 8:28'), null); // already showing
  // split across two pieces of speech
  assert.equal(say('and then Ephesians chapter 2'), 'Ephesians 2:1');
  assert.equal(say('verse 8 says'), 'Ephesians 2:8');
  assert.equal(say('for by grace are ye saved through faith'), null); // already showing
  assert.equal(say('the Lord is my shepherd I shall not want'), 'Psalms 23:1');
});

test('detector: several things said in one piece of speech are applied in order', () => {
  let t = 0;
  const d = new Detector(bible, { quoteMatcher: matcher, now: () => t });
  t += 4000;
  d.push('Turn to John chapter 3 verse 16');
  t += 4000;
  const all = d.pushAll('Let us go to Romans chapter 8 verse 28 and remember the Lord is my shepherd I shall not want next verse');
  assert.deepEqual(all.map((x) => x.label), ['Romans 8:28', 'Psalms 23:1', 'Psalms 23:2']);
});

test('detector: reading on past the verse on screen inside one long piece of speech', () => {
  let t = 0;
  const d = new Detector(bible, { quoteMatcher: matcher, now: () => t });
  t += 4000;
  d.push('turn with me to John chapter 3 verse 16');
  t += 4000;
  const all = d.pushAll('For God so loved the world, that He gave His only begotten Son, that whosoever believeth in Him should not perish, but have everlasting life. For God sent not His Son into the world to condemn the world, but that the world through Him might be saved. Now look at verse 19.');
  assert.deepEqual(all.map((x) => x.label), ['John 3:17', 'John 3:19']);
});
